import React, { useState } from "react";
import { Copy, Check, Terminal, FileText } from "lucide-react";

interface FormattedMessageProps {
  content: string;
}

export function FormattedMessage({ content }: FormattedMessageProps) {
  // Simple custom parser to split code blocks and format text beautifully
  const segments = content.split(/```/);

  return (
    <div className="space-y-3 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
      {segments.map((segment, index) => {
        // Every odd index is a block of code when splitting by "```"
        const isCodeBlock = index % 2 === 1;

        if (isCodeBlock) {
          // Parse lines in the code block to extract language
          const lines = segment.split("\n");
          let language = lines[0].trim() || "text";
          let code = lines.slice(1).join("\n");

          // Clean up trailing newline from splitting
          if (code.endsWith("\n")) {
            code = code.slice(0, -1);
          }

          // If the first line doesn't seem like a language identifier and has spaces,
          // treat it as code and don't slice it.
          if (language.includes(" ") || language.includes("=") || language.includes(";") || language.includes("{")) {
            language = "code";
            code = segment;
          }

          return (
            <div key={index}>
              <CodeBlock language={language} code={code} />
            </div>
          );
        } else {
          // Normal text: split into paragraphs or lists
          const lines = segment.split("\n");
          return (
            <div key={index} className="space-y-2">
              {lines.map((line, lineIdx) => {
                const trimmed = line.trim();

                // Bullet points
                if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
                  return (
                    <ul key={lineIdx} className="list-disc pl-5 my-1 space-y-1">
                      <li>{renderInlineFormatting(trimmed.substring(2))}</li>
                    </ul>
                  );
                }

                // Numbered list items
                const numberedMatch = trimmed.match(/^(\d+)\.\s(.*)/);
                if (numberedMatch) {
                  return (
                    <ol key={lineIdx} className="list-decimal pl-5 my-1 space-y-1">
                      <li value={parseInt(numberedMatch[1], 10)}>
                        {renderInlineFormatting(numberedMatch[2])}
                      </li>
                    </ol>
                  );
                }

                // Bold subtitles/headers
                if (trimmed.startsWith("### ")) {
                  return (
                    <h4 key={lineIdx} className="text-base font-semibold text-slate-900 border-b border-slate-100 pb-1 mt-3">
                      {renderInlineFormatting(trimmed.substring(4))}
                    </h4>
                  );
                }
                if (trimmed.startsWith("## ")) {
                  return (
                    <h3 key={lineIdx} className="text-lg font-bold text-slate-900 mt-4 mb-1">
                      {renderInlineFormatting(trimmed.substring(3))}
                    </h3>
                  );
                }
                if (trimmed.startsWith("# ")) {
                  return (
                    <h2 key={lineIdx} className="text-xl font-black text-slate-950 mt-5 mb-2">
                      {renderInlineFormatting(trimmed.substring(2))}
                    </h2>
                  );
                }

                // Normal row of text (skip if empty because we split by newlines and want tidy spacing)
                if (trimmed === "") {
                  return <div key={lineIdx} className="h-1" />;
                }

                return (
                  <p key={lineIdx} className="text-sm">
                    {renderInlineFormatting(line)}
                  </p>
                );
              })}
            </div>
          );
        }
      })}
    </div>
  );
}

// Sub-component to manage interactive code block with a copying capability
function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const copyToClipboard = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => {
      setCopied(false);
    }, 2000);
  };

  return (
    <div className="relative my-3 rounded-lg border border-slate-200 overflow-hidden font-mono text-xs shadow-sm bg-slate-900 text-slate-200">
      <div className="flex items-center justify-between px-4 py-2 border-b border-slate-800 bg-slate-950 text-slate-400">
        <span className="flex items-center gap-1.5 font-medium lowercase">
          <Terminal className="w-3.5 h-3.5 text-sky-400" />
          {language}
        </span>
        <button
          onClick={copyToClipboard}
          className="flex items-center gap-1 text-[11px] hover:text-white transition-colors cursor-pointer bg-slate-900 px-2 py-1 rounded border border-slate-800 hover:border-slate-700"
          id={`btn-copy-${language}-${Math.random()}`}
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-400" />
              <span>Copied!</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <div className="p-4 overflow-x-auto max-h-[400px] leading-relaxed">
        <code>{code}</code>
      </div>
    </div>
  );
}

// Function to handle inline code highlights, bold text, etc.
function renderInlineFormatting(text: string) {
  // Regex to match markdown links: [text](href)
  // Regex to match bold: **text**
  // Regex to match inline code: `code`
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g);

  return (
    <>
      {parts.map((part, index) => {
        if (part.startsWith("`") && part.endsWith("`")) {
          // Inline code block
          return (
            <code
              key={index}
              className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200 text-[12px] font-mono leading-none"
            >
              {part.slice(1, -1)}
            </code>
          );
        } else if (part.startsWith("**") && part.endsWith("**")) {
          // Strong bold
          return (
            <strong key={index} className="font-semibold text-slate-950 font-sans">
              {part.slice(2, -2)}
            </strong>
          );
        } else if (part.startsWith("[") && part.includes("](")) {
          // Simple Markdown Link
          const textMatch = part.match(/\[([^\]]+)\]/);
          const hrefMatch = part.match(/\(([^)]+)\)/);
          if (textMatch && hrefMatch) {
            return (
              <a
                key={index}
                href={hrefMatch[1]}
                target="_blank"
                rel="noreferrer"
                className="text-sky-600 hover:underline font-semibold"
              >
                {textMatch[1]}
              </a>
            );
          }
        }
        return part;
      })}
    </>
  );
}
