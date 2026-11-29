import type {
  AskCodebaseCitation,
  AskCodebaseResponse,
  DiagramNode,
  GraphNode,
} from '../../../shared/graph.types';
import type { StoredAnalysis } from '../types/app.types';
import { badRequest } from '../types/app.types';
import { buildEvidence, type EvidencePack } from './diagram.service';

const MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash';
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const TIMEOUT_MS = 30_000;
const MAX_GEMINI_ATTEMPTS = 2;
const MAX_QUESTION_LENGTH = 500;
const MAX_CITATIONS = 8;

const STOP_WORDS = new Set([
  'where',
  'what',
  'how',
  'does',
  'the',
  'is',
  'are',
  'was',
  'were',
  'this',
  'that',
  'these',
  'those',
  'repo',
  'repository',
  'code',
  'codebase',
  'and',
  'for',
  'with',
  'from',
  'into',
  'about',
  'which',
  'why',
  'when',
  'who',
  'can',
  'could',
  'would',
  'should',
  'will',
  'has',
  'have',
  'had',
  'been',
  'being',
  'there',
  'their',
  'they',
  'you',
  'your',
  'all',
  'any',
  'not',
  'but',
  'file',
  'files',
]);

interface RawAskCitation {
  path?: unknown;
  reason?: unknown;
}

interface RawAskResponse {
  answer?: unknown;
  citations?: unknown;
  nodeIds?: unknown;
}

function validateQuestion(question: unknown): string {
  if (typeof question !== 'string') {
    throw badRequest('Question must be a non-empty string.');
  }
  const trimmed = question.trim();
  if (trimmed.length === 0) {
    throw badRequest('Question cannot be empty.');
  }
  if (trimmed.length > MAX_QUESTION_LENGTH) {
    throw badRequest(`Question must be at most ${MAX_QUESTION_LENGTH} characters.`);
  }
  return trimmed;
}

function collectRealPaths(pack: EvidencePack, nodes: GraphNode[]): Set<string> {
  const realPaths = new Set<string>();
  for (const file of pack.files) {
    if (file.path) realPaths.add(file.path);
  }
  for (const node of nodes) {
    if (node.type === 'file' && node.path) {
      realPaths.add(node.path);
    }
  }
  return realPaths;
}

function findNodeIdForPath(path: string, diagramNodes: DiagramNode[]): string | undefined {
  const exact = diagramNodes.find((node) => node.paths.includes(path));
  return exact?.id;
}

function normalizeGeminiResponse(
  raw: RawAskResponse,
  question: string,
  realPaths: Set<string>,
  validNodeIds: Set<string>,
  diagramNodes: DiagramNode[],
): AskCodebaseResponse | null {
  const answer = typeof raw.answer === 'string' ? raw.answer.trim() : '';
  if (!answer) return null;

  const citations: AskCodebaseCitation[] = [];
  const seenPaths = new Set<string>();
  const rawCitations = Array.isArray(raw.citations) ? raw.citations : [];

  for (const item of rawCitations) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as RawAskCitation;
    const path = typeof candidate.path === 'string' ? candidate.path.trim() : '';
    if (!path || !realPaths.has(path) || seenPaths.has(path)) continue;

    seenPaths.add(path);
    const reason =
      typeof candidate.reason === 'string' && candidate.reason.trim().length > 0
        ? candidate.reason.trim()
        : undefined;
    const nodeId = findNodeIdForPath(path, diagramNodes);
    citations.push({
      path,
      ...(nodeId ? { nodeId } : {}),
      ...(reason ? { reason } : {}),
    });
    if (citations.length >= MAX_CITATIONS) break;
  }

  const highlightedSet = new Set<string>();
  const rawNodeIds = Array.isArray(raw.nodeIds) ? raw.nodeIds : [];
  for (const id of rawNodeIds) {
    if (typeof id === 'string' && validNodeIds.has(id)) {
      highlightedSet.add(id);
    }
  }
  for (const citation of citations) {
    if (citation.nodeId && validNodeIds.has(citation.nodeId)) {
      highlightedSet.add(citation.nodeId);
    }
  }

  return {
    question,
    answer,
    source: 'gemini',
    citations,
    highlightedNodeIds: [...highlightedSet],
  };
}

async function callGeminiAsk(
  question: string,
  analysis: StoredAnalysis,
  pack: EvidencePack,
): Promise<RawAskResponse | null> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return null;

  const diagramContext = analysis.diagram.nodes.map((node) => ({
    id: node.id,
    label: node.label,
    paths: node.paths,
  }));

  const prompt = [
    `Answer the developer's question about the ${analysis.graph.repository.owner}/${analysis.graph.repository.name} repository.`,
    'Ground every claim, file path, route, model, and symbol strictly in the repository evidence below. Never invent or guess file paths or node IDs.',
    'Return strict JSON only with this exact schema:',
    '{"answer": string, "citations": [{"path": string, "reason": string}], "nodeIds": string[]}',
    '',
    'Rules:',
    '- "answer": Clear, concise plain-English explanation (2 to 6 sentences) directly answering the question.',
    '- "citations": Up to 6 most relevant exact file paths from FILES, each with a short 1-sentence "reason".',
    '- "nodeIds": Matching "id" values from DIAGRAM_NODES that relate to your answer.',
    '',
    `QUESTION: ${question}`,
    `FOLDER_SUMMARY: ${JSON.stringify(pack.folderSummary)}`,
    `FILES: ${JSON.stringify(pack.files)}`,
    `RELATIONSHIPS: ${JSON.stringify(pack.pairs)}`,
    `API_ROUTES: ${JSON.stringify(pack.routes)}`,
    `DATABASE_MODELS: ${JSON.stringify(pack.models)}`,
    `KEY_SYMBOLS: ${JSON.stringify(pack.symbols)}`,
    `DIAGRAM_NODES: ${JSON.stringify(diagramContext)}`,
  ].join('\n');

  const requestBody = JSON.stringify({
    systemInstruction: {
      parts: [
        {
          text: 'You are a senior software engineer answering questions about a repository using only verified static-analysis evidence. Never fabricate file paths.',
        },
      ],
    },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 1200,
      responseMimeType: 'application/json',
      thinkingConfig: { thinkingBudget: 0 },
    },
  });

  for (let attempt = 1; attempt <= MAX_GEMINI_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(`${ENDPOINT}?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        const transient = response.status === 429 || response.status >= 500;
        if (transient && attempt < MAX_GEMINI_ATTEMPTS) {
          await new Promise((resolve) => setTimeout(resolve, 750 * attempt));
          continue;
        }
        return null;
      }

      const body = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }>;
      };
      const rawText = (body.candidates?.[0]?.content?.parts ?? [])
        .map((part) => (typeof part.text === 'string' ? part.text : ''))
        .join('');
      if (!rawText) return null;

      const parsed: unknown = JSON.parse(rawText.replace(/^```(?:json)?\s*|\s*```$/g, ''));
      return parsed && typeof parsed === 'object' ? (parsed as RawAskResponse) : null;
    } catch {
      if (attempt < MAX_GEMINI_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, 750 * attempt));
        continue;
      }
      return null;
    }
  }

  return null;
}

function tokenizeQuestion(question: string): string[] {
  const tokens = question
    .toLowerCase()
    .replace(/[^a-z0-9_/-]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
  return [...new Set(tokens)];
}

function scoreFields(keywords: string[], fields: Array<string | undefined>): number {
  if (keywords.length === 0) return 0;
  const haystack = fields
    .filter((field): field is string => Boolean(field))
    .join(' ')
    .toLowerCase();
  if (!haystack) return 0;

  let score = 0;
  for (const keyword of keywords) {
    if (haystack.includes(keyword)) {
      score += 1;
    }
  }
  return score;
}

interface ScoredItem<T> {
  item: T;
  score: number;
}

function topScored<T>(items: T[], keywords: string[], getFields: (item: T) => Array<string | undefined>, limit: number): Array<ScoredItem<T>> {
  return items
    .map((item) => ({ item, score: scoreFields(keywords, getFields(item)) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

function buildStaticAnswer(
  analysis: StoredAnalysis,
  question: string,
  realPaths: Set<string>,
  validNodeIds: Set<string>,
): AskCodebaseResponse {
  const keywords = tokenizeQuestion(question);
  const diagramNodes = analysis.diagram.nodes;
  const graphNodes = analysis.graph.nodes;

  const matchedBlocks = topScored(
    diagramNodes,
    keywords,
    (node) => [node.label, node.tagline, node.description, node.kind, node.group, ...node.paths],
    4,
  );

  const fileNodes = graphNodes.filter((node) => node.type === 'file' && node.path && realPaths.has(node.path));
  const matchedFiles = topScored(
    fileNodes,
    keywords,
    (node) => [node.path, node.name, node.category],
    5,
  );

  const routeNodes = graphNodes.filter((node) => node.type === 'api_route');
  const matchedRoutes = topScored(
    routeNodes,
    keywords,
    (node) => [node.name, node.file, node.category],
    4,
  );

  const modelNodes = graphNodes.filter((node) => node.type === 'database_model');
  const matchedModels = topScored(
    modelNodes,
    keywords,
    (node) => [node.name, node.file, node.category],
    4,
  );

  const symbolNodes = graphNodes.filter(
    (node) => (node.type === 'function' || node.type === 'class') && node.file,
  );
  const matchedSymbols = topScored(
    symbolNodes,
    keywords,
    (node) => [node.name, node.file, node.category],
    5,
  );

  const citations: AskCodebaseCitation[] = [];
  const seenPaths = new Set<string>();
  const addCitation = (path: string | undefined, reason: string) => {
    if (!path || !realPaths.has(path) || seenPaths.has(path) || citations.length >= MAX_CITATIONS) {
      return;
    }
    seenPaths.add(path);
    const nodeId = findNodeIdForPath(path, diagramNodes);
    citations.push({
      path,
      ...(nodeId ? { nodeId } : {}),
      reason,
    });
  };

  for (const { item } of matchedFiles) {
    addCitation(
      item.path,
      `File matches query keywords${item.category ? ` (${item.category})` : ''}.`,
    );
  }
  for (const { item } of matchedRoutes) {
    addCitation(item.file, `Defines API route ${item.name}.`);
  }
  for (const { item } of matchedModels) {
    addCitation(item.file, `Defines database model ${item.name}.`);
  }
  for (const { item } of matchedSymbols) {
    addCitation(item.file, `Defines ${item.type} ${item.name}.`);
  }
  for (const { item } of matchedBlocks) {
    for (const path of item.paths) {
      addCitation(path, `Part of the "${item.label}" architecture block.`);
    }
  }

  const highlightedSet = new Set<string>();
  for (const { item } of matchedBlocks) {
    if (validNodeIds.has(item.id)) highlightedSet.add(item.id);
  }
  for (const citation of citations) {
    if (citation.nodeId && validNodeIds.has(citation.nodeId)) {
      highlightedSet.add(citation.nodeId);
    }
  }

  const parts: string[] = [];
  if (matchedBlocks.length > 0) {
    const blockLabels = matchedBlocks.map(({ item }) => `"${item.label}"`).join(', ');
    parts.push(`In the architecture diagram, this relates most closely to ${blockLabels}.`);
  }
  if (matchedFiles.length > 0) {
    const fileList = matchedFiles.map(({ item }) => `\`${item.path}\``).join(', ');
    parts.push(`Relevant source files include ${fileList}.`);
  }
  if (matchedRoutes.length > 0) {
    const routeList = matchedRoutes
      .map(({ item }) => `${item.name}${item.file ? ` (${item.file})` : ''}`)
      .join(', ');
    parts.push(`Matching API routes: ${routeList}.`);
  }
  if (matchedModels.length > 0) {
    const modelList = matchedModels
      .map(({ item }) => `${item.name}${item.file ? ` (${item.file})` : ''}`)
      .join(', ');
    parts.push(`Matching data models: ${modelList}.`);
  }
  if (matchedSymbols.length > 0) {
    const symbolList = matchedSymbols
      .map(({ item }) => `${item.name} (${item.file})`)
      .join(', ');
    parts.push(`Key symbols found: ${symbolList}.`);
  }

  if (parts.length === 0) {
    const fallbackBlocks = diagramNodes.filter((node) => node.paths.length > 0).slice(0, 3);
    for (const block of fallbackBlocks) {
      if (validNodeIds.has(block.id)) highlightedSet.add(block.id);
      if (block.paths[0]) {
        addCitation(block.paths[0], `Primary file for the "${block.label}" block.`);
      }
    }
    const repoName = `${analysis.graph.repository.owner}/${analysis.graph.repository.name}`;
    parts.push(
      analysis.diagram.summary ||
        `No exact keyword matches were found for "${question}" in ${repoName}.`,
    );
    if (fallbackBlocks.length > 0) {
      parts.push(
        `Main architectural blocks in this repository include ${fallbackBlocks.map((b) => `"${b.label}"`).join(', ')}.`,
      );
    }
  }

  return {
    question,
    answer: parts.join(' '),
    source: 'static',
    citations,
    highlightedNodeIds: [...highlightedSet],
  };
}

/**
 * Answers a natural-language question about an analyzed repository using
 * Gemini grounded in static-analysis evidence, with a deterministic fallback.
 */
export async function answerCodebaseQuestion(
  analysis: StoredAnalysis,
  question: string,
): Promise<AskCodebaseResponse> {
  const trimmedQuestion = validateQuestion(question);
  const pack = buildEvidence(analysis.graph);
  const realPaths = collectRealPaths(pack, analysis.graph.nodes);
  const validNodeIds = new Set(analysis.diagram.nodes.map((node) => node.id));

  const geminiRaw = await callGeminiAsk(trimmedQuestion, analysis, pack);
  if (geminiRaw) {
    const grounded = normalizeGeminiResponse(
      geminiRaw,
      trimmedQuestion,
      realPaths,
      validNodeIds,
      analysis.diagram.nodes,
    );
    if (grounded) {
      return grounded;
    }
  }

  return buildStaticAnswer(analysis, trimmedQuestion, realPaths, validNodeIds);
}
