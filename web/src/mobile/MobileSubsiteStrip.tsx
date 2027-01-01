import { useChatStore } from '../stores/chatStore';
import { SiteIcon } from '../components/common/SiteIcon';

export function MobileSubsiteStrip() {
  const quickLinks = useChatStore((s) => s.quickLinks);

  if (quickLinks.length === 0) return null;

  return (
    <nav className="m-subsite-strip" aria-label="子站快速入口">
      {quickLinks.map((site) => (
        <a
          key={site.site}
          href={site.url}
          target="_blank"
          rel="noopener noreferrer"
          className="m-subsite-pill"
          title={site.description}
        >
          <SiteIcon site={site.site} size={14} />
          <span>{site.name}</span>
        </a>
      ))}
    </nav>
  );
}
