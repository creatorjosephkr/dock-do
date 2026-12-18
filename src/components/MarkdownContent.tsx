import React from "react";
import { openUrl } from "@tauri-apps/plugin-opener";

interface MarkdownContentProps {
  content: string;
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches: `code`, **bold**, *italic*, [label](url)
  const tokenRegex =
    /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[12px] text-sky-300"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={key} className="font-semibold text-zinc-100">
          {renderInline(token.slice(2, -2), `${key}-b`)}
        </strong>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={key} className="italic text-zinc-200">
          {renderInline(token.slice(1, -1), `${key}-i`)}
        </em>
      );
    } else if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(token);
      if (linkMatch) {
        const [, label, url] = linkMatch;
        nodes.push(
          <button
            key={key}
            type="button"
            onClick={() => {
              void openUrl(url);
            }}
            className="inline text-sky-400 underline underline-offset-2 hover:text-sky-300 cursor-pointer"
          >
            {label}
          </button>
        );
      } else {
        nodes.push(token);
      }
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

export function MarkdownContent({ content }: MarkdownContentProps) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      elements.push(
        <pre
          key={`code-${i}`}
          className="my-2 overflow-x-auto rounded-lg border border-zinc-700/70 bg-zinc-950/90 p-3 font-mono text-xs leading-relaxed text-zinc-200"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      elements.push(
        <hr key={`hr-${i}`} className="my-3 border-zinc-700/70" />
      );
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const headingClasses =
        level === 1
          ? "mt-3 mb-1.5 text-base font-bold text-zinc-50"
          : level === 2
            ? "mt-3 mb-1.5 text-[15px] font-bold text-zinc-100"
            : level === 3
              ? "mt-2.5 mb-1 text-sm font-semibold text-zinc-100"
              : "mt-2 mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-300";

      elements.push(
        <div key={`h-${i}`} className={headingClasses}>
          {renderInline(text, `h-${i}`)}
        </div>
      );
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      elements.push(
        <blockquote
          key={`q-${i}`}
          className="my-2 border-l-2 border-sky-500/70 pl-3 text-xs leading-relaxed text-zinc-300"
        >
          {renderInline(quoteLines.join(" "), `q-${i}`)}
        </blockquote>
      );
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: { indent: number; text: string }[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const rawLine = lines[i];
        const indent = rawLine.search(/\S|$/);
        const itemText = rawLine.trim().replace(/^[-*+]\s+/, "");
        items.push({ indent, text: itemText });
        i += 1;
      }
      elements.push(
        <ul key={`ul-${i}`} className="my-1.5 space-y-1 text-[13px] leading-relaxed text-zinc-300">
          {items.map((item, idx) => (
            <li
              key={`ul-${i}-${idx}`}
              className="flex items-start gap-2"
              style={{ paddingLeft: `${Math.min(item.indent, 6) * 6}px` }}
            >
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400/80" />
              <span className="flex-1">{renderInline(item.text, `ul-${i}-${idx}`)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: { num: string; text: string }[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const m = /^\s*(\d+)\.\s+(.+)$/.exec(lines[i]);
        if (m) {
          items.push({ num: m[1], text: m[2] });
        }
        i += 1;
      }
      elements.push(
        <ol key={`ol-${i}`} className="my-1.5 space-y-1 text-[13px] leading-relaxed text-zinc-300">
          {items.map((item, idx) => (
            <li key={`ol-${i}-${idx}`} className="flex items-start gap-2">
              <span className="shrink-0 font-medium text-sky-400/90">
                {item.num}.
              </span>
              <span className="flex-1">{renderInline(item.text, `ol-${i}-${idx}`)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trim().startsWith("#") &&
      !lines[i].trim().startsWith("```") &&
      !lines[i].trim().startsWith(">") &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }

    elements.push(
      <p key={`p-${i}`} className="my-1.5 text-[13px] leading-relaxed text-zinc-300">
        {renderInline(paraLines.join(" "), `p-${i}`)}
      </p>
    );
  }

  return <div className="space-y-0.5">{elements}</div>;
}
