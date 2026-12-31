import {
  BookOpen,
  Box,
  CalendarHeart,
  Gamepad2,
  GitBranch,
  Globe,
  Sparkles,
} from 'lucide-react';
import type { SiteId } from '../../types/contract';

export function SiteIcon({
  site,
  size = 14,
}: {
  site: SiteId | 'hub' | 'portal';
  size?: number;
}) {
  const props = { size, strokeWidth: 1.75, 'aria-hidden': true as const };
  switch (site) {
    case 'clawdrop':
      return <Box {...props} />;
    case 'nbd':
      return <CalendarHeart {...props} />;
    case 'plos':
      return <BookOpen {...props} />;
    case 'games':
      return <Gamepad2 {...props} />;
    case 'algomind':
      return <GitBranch {...props} />;
    case 'uf':
      return <Globe {...props} />;
    default:
      return <Sparkles {...props} />;
  }
}
