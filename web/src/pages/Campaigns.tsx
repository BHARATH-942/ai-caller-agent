import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { Button, PageHeader } from '@/components/ui';
import { CampaignsTable } from '@/components/campaign';

export default function Campaigns() {
  return <>
    <PageHeader title="Campaigns" description="Create, launch and monitor voice announcements." actions={<Link to="/campaigns/new"><Button><Plus className="h-4 w-4" />Create campaign</Button></Link>} />
    <CampaignsTable pageSize={10} />
  </>;
}
