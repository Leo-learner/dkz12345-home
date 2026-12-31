import { Archive, FileCode2, FileImage, FileText, File } from 'lucide-react';

function resolveFileCategory(name: string, mimeType: string): {
  bg: string;
  label: string;
  kind: 'pdf' | 'doc' | 'code' | 'image' | 'archive' | 'default';
} {
  const lowerName = name.toLowerCase();
  const lowerMime = mimeType.toLowerCase();

  if (lowerMime.includes('pdf') || lowerName.endsWith('.pdf')) {
    return { bg: 'var(--file-pdf-bg)', label: 'PDF', kind: 'pdf' };
  }
  if (
    lowerMime.startsWith('image/') ||
    /\.(png|jpe?g|gif|webp|svg|avif|heic)$/.test(lowerName)
  ) {
    return { bg: 'var(--file-image-bg)', label: 'IMG', kind: 'image' };
  }
  if (
    lowerMime.includes('zip') ||
    lowerMime.includes('tar') ||
    lowerMime.includes('gzip') ||
    /\.(zip|tar|gz|tgz|rar|7z)$/.test(lowerName)
  ) {
    return { bg: 'var(--file-archive-bg)', label: 'ZIP', kind: 'archive' };
  }
  if (
    lowerMime.includes('markdown') ||
    lowerMime.includes('json') ||
    lowerMime.includes('javascript') ||
    lowerMime.includes('typescript') ||
    /\.(md|mdx|ts|tsx|js|jsx|json|yaml|yml|py|go|rs|sh|css|html|sql|txt)$/.test(lowerName)
  ) {
    return { bg: 'var(--file-code-bg)', label: 'CODE', kind: 'code' };
  }
  if (
    lowerMime.includes('word') ||
    lowerMime.includes('document') ||
    lowerMime.includes('sheet') ||
    lowerMime.includes('presentation') ||
    /\.(docx?|xlsx?|pptx?|csv)$/.test(lowerName)
  ) {
    return { bg: 'var(--file-doc-bg)', label: 'DOC', kind: 'doc' };
  }
  return { bg: 'var(--file-default-bg)', label: 'FILE', kind: 'default' };
}

export function FileTypeBadge({ name, mimeType }: { name: string; mimeType: string }) {
  const cat = resolveFileCategory(name, mimeType);
  return (
    <span
      className="file-type-badge"
      style={{ backgroundColor: cat.bg }}
      aria-hidden="true"
      title={cat.label}
    >
      {cat.kind === 'pdf' && <FileText size={18} strokeWidth={1.9} />}
      {cat.kind === 'doc' && <FileText size={18} strokeWidth={1.9} />}
      {cat.kind === 'code' && <FileCode2 size={18} strokeWidth={1.9} />}
      {cat.kind === 'image' && <FileImage size={18} strokeWidth={1.9} />}
      {cat.kind === 'archive' && <Archive size={18} strokeWidth={1.9} />}
      {cat.kind === 'default' && <File size={18} strokeWidth={1.9} />}
    </span>
  );
}
