import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Pencil, Plus, Search, Trash2, Upload, Users } from 'lucide-react';
import { api, qs } from '@/lib/api';
import type { Contact, Paged } from '@/lib/types';
import { fmtDay } from '@/lib/utils';
import { Button, Card, Checkbox, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Pagination, Select, StatusBadge, Table, TableSkeleton, Td, Textarea, Th, label } from '@/components/ui';

const schema = z.object({ name: z.string().max(120), phone: z.string().min(6, 'Phone is required'), email: z.string().optional(), groupName: z.string().max(60).optional(), tags: z.string().optional(),
  consentStatus: z.enum(['granted', 'pending', 'opted_out']), consentSource: z.string().max(120).optional(), notes: z.string().max(500).optional() });
type F = z.infer<typeof schema>;

export default function Contacts() {
  const qc = useQueryClient();
  const [f, setF] = useState({ search: '', group: 'all', consent: 'all', tag: '' }); const [page, setPage] = useState(1);
  const [edit, setEdit] = useState<Contact | 'new' | null>(null); const [importing, setImporting] = useState(false);
  const set = (k: string, v: string) => { setF({ ...f, [k]: v }); setPage(1); };
  const groups = useQuery({ queryKey: ['contacts', 'groups'], queryFn: () => api.get<{ data: { name: string; count: number }[] }>('/contacts/groups') });
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['contacts', f, page], queryFn: () => api.get<Paged<Contact>>(`/contacts${qs({ ...f, page, pageSize: 10 })}`), placeholderData: (p) => p });
  const del = useMutation({ mutationFn: (id: string) => api.del(`/contacts/${id}`), onSuccess: () => { toast.success('Contact deleted'); qc.invalidateQueries({ queryKey: ['contacts'] }); }, onError: (e: Error) => toast.error(e.message) });

  return <>
    <PageHeader title="Contacts" description="People who have agreed to receive your announcements."
      actions={<><Button variant="outline" onClick={() => setImporting(true)}><Upload className="h-4 w-4" />Import CSV</Button><Button onClick={() => setEdit('new')}><Plus className="h-4 w-4" />Add contact</Button></>} />
    <Card>
      <div className="grid gap-3 border-b p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input className="pl-9" placeholder="Search name, phone, email…" value={f.search} onChange={(e) => set('search', e.target.value)} aria-label="Search contacts" /></div>
        <Select value={f.group} onChange={(e) => set('group', e.target.value)} aria-label="Group"><option value="all">All groups</option>{groups.data?.data.filter((g) => g.name).map((g) => <option key={g.name} value={g.name}>{g.name} ({g.count})</option>)}</Select>
        <Select value={f.consent} onChange={(e) => set('consent', e.target.value)} aria-label="Consent"><option value="all">Any consent status</option><option value="granted">Consent granted</option><option value="pending">Pending</option><option value="opted_out">Opted out</option></Select>
        <Input placeholder="Filter by tag" value={f.tag} onChange={(e) => set('tag', e.target.value)} aria-label="Tag" />
      </div>
      {error ? <ErrorState error={error} retry={() => refetch()} /> : isLoading ? <TableSkeleton cols={6} /> : !data?.data.length ? <EmptyState icon={<Users className="h-6 w-6" />} title="No contacts" description="Add people individually or import a CSV. You'll be asked to confirm consent." action={<Button onClick={() => setEdit('new')}>Add contact</Button>} /> : <>
        <Table><thead><tr><Th>Name</Th><Th>Phone</Th><Th>Group</Th><Th>Tags</Th><Th>Consent</Th><Th>Added</Th><Th className="text-right">Actions</Th></tr></thead>
          <tbody>{data.data.map((c) => <tr key={c.id} className="hover:bg-muted/40">
            <Td className="font-medium">{c.name || '—'}{c.email && <span className="block text-xs font-normal text-muted-foreground">{c.email}</span>}</Td><Td className="font-mono text-xs">{c.phone}</Td><Td>{c.group_name ?? '—'}</Td>
            <Td><div className="flex gap-1">{c.tags.map((t) => <span key={t} className="rounded-full bg-primary-soft px-2 py-0.5 text-xs text-primary">{t}</span>)}</div></Td>
            <Td><StatusBadge status={c.consent_status} /><span className="block text-xs text-muted-foreground" title={c.consent_source ?? ''}>{c.consent_timestamp ? fmtDay(c.consent_timestamp) : ''}{c.consent_source ? ` · ${c.consent_source}` : ''}</span></Td>
            <Td className="text-muted-foreground">{fmtDay(c.created_at)}</Td>
            <Td><div className="flex justify-end gap-1"><Button variant="ghost" size="icon" aria-label="Edit" onClick={() => setEdit(c)}><Pencil className="h-4 w-4" /></Button>
              <Button variant="ghost" size="icon" aria-label="Delete" onClick={() => confirm(`Delete ${c.name || c.phone}?`) && del.mutate(c.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button></div></Td></tr>)}</tbody></Table>
        <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} /></>}
    </Card>
    {edit && <ContactForm contact={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    {importing && <ImportDialog onClose={() => setImporting(false)} />}
  </>;
}

function ContactForm({ contact, onClose }: { contact: Contact | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { register, handleSubmit, formState: { errors } } = useForm<F>({ resolver: zodResolver(schema), defaultValues: contact ? { name: contact.name, phone: contact.phone, email: contact.email ?? '', groupName: contact.group_name ?? '', tags: contact.tags.join(', '), consentStatus: contact.consent_status, consentSource: contact.consent_source ?? '', notes: contact.notes ?? '' } : { name: '', phone: '', consentStatus: 'granted', consentSource: 'Verbal / in person' } });
  const m = useMutation({
    mutationFn: (v: F) => { const body = { ...v, tags: (v.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean) }; return contact ? api.put(`/contacts/${contact.id}`, body) : api.post('/contacts', body); },
    onSuccess: () => { toast.success(contact ? 'Contact updated' : 'Contact added'); qc.invalidateQueries({ queryKey: ['contacts'] }); onClose(); }, onError: (e: Error) => toast.error(e.message),
  });
  return <Modal open onOpenChange={(o) => !o && onClose()} title={contact ? 'Edit contact' : 'Add contact'}
    footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} onClick={handleSubmit((v) => m.mutate(v))}>Save</Button></>}>
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => e.preventDefault()}>
      <Field label="Name" error={errors.name?.message}><Input {...register('name')} /></Field>
      <Field label="Phone" error={errors.phone?.message} hint="Default country: India (+91). Use +country code for others."><Input {...register('phone')} placeholder="98765 43210" /></Field>
      <Field label="Email (optional)"><Input type="email" {...register('email')} /></Field><Field label="Group"><Input {...register('groupName')} placeholder="College friends" /></Field>
      <Field label="Tags" hint="Comma separated"><Input {...register('tags')} placeholder="vip, volunteer" /></Field>
      <Field label="Consent status"><Select {...register('consentStatus')}><option value="granted">Granted</option><option value="pending">Pending</option><option value="opted_out">Opted out</option></Select></Field>
      <Field label="Source of consent" className="sm:col-span-2"><Input {...register('consentSource')} placeholder="Signed up at event, WhatsApp opt-in…" /></Field>
      <Field label="Notes" className="sm:col-span-2"><Textarea className="min-h-[70px]" {...register('notes')} /></Field>
    </form></Modal>;
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient(); const file = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState(''); const [group, setGroup] = useState(''); const [source, setSource] = useState('CSV import'); const [ok, setOk] = useState(false);
  const m = useMutation({
    mutationFn: () => api.post<{ added: number; skipped: number; invalid: unknown[] }>('/contacts/import', { csv, groupName: group || undefined, consentSource: source, consentConfirmed: ok }),
    onSuccess: (r) => { toast.success(`Imported ${r.added}. Skipped ${r.skipped}, invalid ${r.invalid.length}.`); qc.invalidateQueries({ queryKey: ['contacts'] }); onClose(); }, onError: (e: Error) => toast.error(e.message),
  });
  return <Modal open onOpenChange={(o) => !o && onClose()} title="Import contacts from CSV" description="Columns: phone (required) and name (optional). A header row is optional."
    footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!csv || !ok} loading={m.isPending} onClick={() => m.mutate()}>Import</Button></>}>
    <div className="space-y-3">
      <input ref={file} type="file" accept=".csv,text/csv,text/plain" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) { if (f.size > 1_500_000) return toast.error('File too large (max 1.5 MB)'); setCsv(await f.text()); } }} />
      <Button variant="outline" className="w-full" onClick={() => file.current?.click()}><Upload className="h-4 w-4" />{csv ? `Loaded ${csv.split('\n').length} lines — choose another` : 'Choose CSV file'}</Button>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Group (optional)"><Input value={group} onChange={(e) => setGroup(e.target.value)} placeholder="Event attendees" /></Field><Field label="Consent source"><Input value={source} onChange={(e) => setSource(e.target.value)} /></Field></div>
      <Checkbox checked={ok} onChange={setOk}>I confirm everyone in this file has consented to receive automated calls from me. Opted-out numbers are skipped.</Checkbox>
    </div></Modal>;
}
void label;
