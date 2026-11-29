import type { RepoDiagram } from '../types';

/** Builds a clean ARCHITECTURE.md document from a RepoDiagram. */
export function buildArchitectureMarkdown(diagram: RepoDiagram): string {
  const { owner, name } = diagram.repository;
  const overview = (diagram.overview || diagram.summary || '').trim();
  const sections: string[] = [`# ${owner}/${name} Architecture`];

  if (overview) {
    sections.push(overview);
  }

  if (diagram.mermaid.trim()) {
    sections.push(`## Flowchart\n\n\`\`\`mermaid\n${diagram.mermaid.trim()}\n\`\`\``);
  }

  if (diagram.walkthrough && diagram.walkthrough.length > 0) {
    const steps = diagram.walkthrough.map(
      (step, index) => `${index + 1}. **${step.title}** — ${step.explanation}`,
    );
    sections.push(`## Guided Walkthrough\n\n${steps.join('\n')}`);
  }

  if (diagram.nodes.length > 0) {
    const components = diagram.nodes.map((node) => {
      const lines: string[] = [`### ${node.label}`];
      if (node.tagline?.trim()) {
        lines.push(`*${node.tagline.trim()}*`);
      }
      if (node.description.trim()) {
        lines.push(node.description.trim());
      }
      if (node.paths.length > 0) {
        lines.push(`Paths: ${node.paths.map((p) => `\`${p}\``).join(', ')}`);
      }
      return lines.join('\n\n');
    });
    sections.push(`## Components\n\n${components.join('\n\n')}`);
  }

  return `${sections.join('\n\n')}\n`;
}

function triggerBlobDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** Triggers a browser download for a text-based file. */
export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  triggerBlobDownload(filename, blob);
}

function resolveSvgDimensions(svgElement: SVGSVGElement): { width: number; height: number } {
  const vb = svgElement.viewBox?.baseVal;
  if (vb && vb.width > 0 && vb.height > 0) {
    return { width: vb.width, height: vb.height };
  }
  const rect = svgElement.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    return { width: rect.width, height: rect.height };
  }
  return { width: 800, height: 600 };
}

function serializeSvg(svgElement: SVGSVGElement): { markup: string; width: number; height: number } {
  const clone = svgElement.cloneNode(true) as SVGSVGElement;
  const { width, height } = resolveSvgDimensions(svgElement);

  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  clone.setAttribute('width', String(Math.ceil(width)));
  clone.setAttribute('height', String(Math.ceil(height)));
  if (!clone.getAttribute('viewBox')) {
    clone.setAttribute('viewBox', `0 0 ${width} ${height}`);
  }

  const markup = new XMLSerializer().serializeToString(clone);
  return { markup, width, height };
}

/** Clones and serializes the rendered SVG element and triggers a file download. */
export function exportRenderedSvg(svgElement: SVGSVGElement | null, filename: string): boolean {
  if (!svgElement) return false;
  const { markup } = serializeSvg(svgElement);
  downloadTextFile(filename, markup, 'image/svg+xml;charset=utf-8');
  return true;
}

/** Renders the SVG onto a 2x #F7F6F3 canvas via a data URL and downloads it as PNG. */
export function exportRenderedPng(svgElement: SVGSVGElement | null, filename: string): Promise<boolean> {
  if (!svgElement) return Promise.resolve(false);

  const { markup, width, height } = serializeSvg(svgElement);
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;

  return new Promise<boolean>((resolve) => {
    const img = new Image();

    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(width * scale));
      canvas.height = Math.max(1, Math.ceil(height * scale));

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(false);
        return;
      }

      ctx.fillStyle = '#F7F6F3';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, width, height);

      try {
        canvas.toBlob((blob) => {
          if (!blob) {
            resolve(false);
            return;
          }
          triggerBlobDownload(filename, blob);
          resolve(true);
        }, 'image/png');
      } catch {
        resolve(false);
      }
    };

    img.onerror = () => resolve(false);
    img.src = dataUrl;
  });
}
