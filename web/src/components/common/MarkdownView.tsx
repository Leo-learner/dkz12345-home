import DOMPurify from 'dompurify';
import { Marked } from 'marked';
import { memo, useEffect, useMemo, useRef } from 'react';
import { copyToClipboard } from '../../utils/format';

const markedInstance = new Marked({
  gfm: true,
  breaks: true,
});

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

markedInstance.use({
  renderer: {
    code({ text, lang }) {
      const safeLang = (lang || 'text').replace(/[^a-zA-Z0-9_+#.-]/g, '').slice(0, 24) || 'text';
      const escaped = escapeHtml(text);
      return `<pre><div class="code-block-header"><span>${safeLang}</span><button type="button" class="code-copy-btn" data-copy-code="1">复制</button></div><code>${escaped}</code></pre>`;
    },
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      const safeHref = href || '#';
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
      return `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer"${titleAttr}>${text}</a>`;
    },
  },
});

export const MarkdownView = memo(function MarkdownView({
  content,
  streaming = false,
}: {
  content: string;
  streaming?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  const sanitizedHtml = useMemo(() => {
    if (!content) return '';
    const rawHtml = markedInstance.parse(content, { async: false });
    return DOMPurify.sanitize(rawHtml, {
      ADD_ATTR: ['target', 'rel', 'data-copy-code'],
      FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form'],
    });
  }, [content]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const btn = target?.closest<HTMLButtonElement>('button[data-copy-code="1"]');
      if (!btn) return;
      const codeEl = btn.closest('pre')?.querySelector('code');
      const codeText = codeEl?.textContent || '';
      if (!codeText) return;
      void copyToClipboard(codeText).then((ok) => {
        if (!ok) return;
        const prev = btn.textContent;
        btn.textContent = '已复制 ✓';
        window.setTimeout(() => {
          btn.textContent = prev || '复制';
        }, 1800);
      });
    };

    el.addEventListener('click', handleClick);
    return () => el.removeEventListener('click', handleClick);
  }, []);

  return (
    <div className="markdown-prose">
      <div ref={containerRef} dangerouslySetInnerHTML={{ __html: sanitizedHtml }} />
      {streaming && <span className="stream-cursor" aria-hidden="true" />}
    </div>
  );
});
