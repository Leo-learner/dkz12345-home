import { memo } from 'react';
import type { PortalCard } from '../../types/contract';
import { ConfirmationCard } from './ConfirmationCard';
import { FileListCard } from './FileListCard';
import { QuickLinksCard } from './QuickLinksCard';
import { StatusSummaryCard } from './StatusSummaryCard';
import { UploadRequestCard } from './UploadRequestCard';

export const CardRenderer = memo(function CardRenderer({ card }: { card: PortalCard }) {
  switch (card.type) {
    case 'file_list':
      return <FileListCard card={card} />;
    case 'upload_request':
      return <UploadRequestCard card={card} />;
    case 'confirmation':
      return <ConfirmationCard card={card} />;
    case 'quick_links':
      return <QuickLinksCard card={card} />;
    case 'status_summary':
      return <StatusSummaryCard card={card} />;
    default:
      return null;
  }
});
