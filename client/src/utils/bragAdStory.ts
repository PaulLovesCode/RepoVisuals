import type { AnalyzeResponse } from '../types';

export interface AdFlowStep {
  title: string;
  detail: string;
  fileName?: string;
}

export interface AdValueCard {
  title: string;
  summary: string;
  tag: string;
}

export interface BragAdStory {
  repoName: string;
  owner: string;
  branch: string;
  audience: string;
  pitch: string;
  problemHeadline: string;
  problemPoints: string[];
  solutionTagline: string;
  flowSteps: AdFlowStep[];
  valueCards: AdValueCard[];
  statsLine: string;
}

function splitSentences(raw: string): string[] {
  return raw
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length > 15 &&
        !/derived from static|does not claim runtime|the codebase is organized around|it builds on libraries|this explanation combines|this explanation is derived|source repository with \d+|organized around .* file|organizes \d+ (?:source )?file/i.test(s),
    );
}

function inferAudience(corpus: string): string {
  const lower = corpus.toLowerCase();
  if (/\b(agent|llm|ai|prompt|skill|claude|codex|copilot|mcp)\b/.test(lower)) {
    return 'Developers & AI Coding Agents';
  }
  if (/\b(react|vue|svelte|frontend|ui|browser|tailwind|dashboard|web app)\b/.test(lower)) {
    return 'Frontend & Product Engineers';
  }
  if (/\b(api|server|express|fastapi|database|backend|microservice|endpoint|cli)\b/.test(lower)) {
    return 'Backend Engineers & Dev Teams';
  }
  if (/\b(test|qa|ci|deploy|docker|infra|pipeline|automation)\b/.test(lower)) {
    return 'DevOps & Engineering Teams';
  }
  return 'Developers & Engineering Teams';
}

function inferProblem(sentences: string[], repoName: string, corpus: string): { headline: string; points: string[] } {
  const problemSentence = sentences.find((s) =>
    /\b(problem|solve|solves|without|instead of|replace|complex|manual|hard to|struggle|challenge|eliminates|simplifies)\b/i.test(s),
  );
  const lower = corpus.toLowerCase();

  let points = ['Scattered setup & tribal knowledge', 'Slow onboarding across modules', 'Hard-to-trace system flow'];
  if (/\b(agent|skill|prompt|workflow)\b/.test(lower)) {
    points = ['Inconsistent agent behavior', 'Ad-hoc prompts & missing structure', 'Manual context wiring'];
  } else if (/\b(api|route|database|server)\b/.test(lower)) {
    points = ['Disconnected routes & data models', 'Boilerplate & brittle wiring', 'Opaque request lifecycles'];
  } else if (/\b(ui|frontend|component|react)\b/.test(lower)) {
    points = ['Tangled UI state & views', 'Repeated interface boilerplate', 'Slow feature iteration'];
  }

  return {
    headline: problemSentence ?? `Without ${repoName}, teams spend hours stitching together what should work out of the box.`,
    points,
  };
}

/**
 * Converts a repository analysis into a 5-beat product advertisement storyboard:
 * Audience -> Problem -> How it works -> Value proof -> Call to action.
 */
export function buildBragAdStory(analysis: AnalyzeResponse): BragAdStory {
  const { repository, stats } = analysis.summary;
  const { overview, summary, walkthrough, nodes } = analysis.diagram;

  const corpus = [
    overview ?? '',
    summary ?? '',
    ...nodes.map((n) => `${n.label} ${n.tagline ?? ''} ${n.description}`),
  ].join(' ');

  const sentences = splitSentences(overview?.trim() || summary || '');
  const pitch =
    sentences[0] ||
    `${repository.name} brings ${stats.architectureModules} clean modules into one cohesive developer experience.`;

  const audience = inferAudience(corpus);
  const { headline: problemHeadline, points: problemPoints } = inferProblem(sentences, repository.name, corpus);

  const flowSteps: AdFlowStep[] =
    walkthrough && walkthrough.length >= 2
      ? walkthrough.slice(0, 3).map((step) => {
          const matchedNode = nodes.find((n) => step.nodeIds.includes(n.id));
          return {
            title: step.title,
            detail: step.explanation,
            fileName: matchedNode?.paths[0]?.split('/').pop(),
          };
        })
      : nodes
          .filter((n) => n.shape !== 'circle' && n.shape !== 'hexagon')
          .slice(0, 3)
          .map((n) => ({
            title: n.label,
            detail: n.tagline || n.description || `Powers the ${n.label.toLowerCase()} layer.`,
            fileName: n.paths[0]?.split('/').pop(),
          }));

  const valueCards: AdValueCard[] = nodes
    .filter((n) => n.shape !== 'circle' && n.shape !== 'hexagon')
    .slice(0, 3)
    .map((n) => ({
      title: n.label,
      summary: n.tagline || n.description || `Clean, modular ${n.label.toLowerCase()} layer with clear boundaries.`,
      tag: n.group || n.kind.toUpperCase(),
    }));

  if (valueCards.length === 0) {
    valueCards.push({
      title: repository.name,
      summary: pitch,
      tag: 'CORE',
    });
  }

  return {
    repoName: repository.name,
    owner: repository.owner,
    branch: repository.branch,
    audience,
    pitch,
    problemHeadline,
    problemPoints,
    solutionTagline: sentences[1] || `From input to output in ${stats.architectureModules} steps, fully integrated.`,
    flowSteps,
    valueCards,
    statsLine: `${stats.files} files · ${stats.symbols} symbols · ${stats.architectureModules} modules`,
  };
}
