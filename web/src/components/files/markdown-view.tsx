"use client";

import ReactMarkdown from "react-markdown";

/** Markdown as formatted text. Raw HTML in the file is shown as text, never run (react-markdown's default). */
export default function MarkdownView({ source }: { source: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow">
              {children}
            </a>
          ),
          img: ({ alt }) => <span className="text-ink-muted">[image: {alt || "untitled"}]</span>,
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
