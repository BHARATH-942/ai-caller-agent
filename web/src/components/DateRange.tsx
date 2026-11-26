import { Input, Select } from './ui';

export type RangeState = { preset: 'today' | '7d' | '30d' | 'custom'; from: string; to: string };
export const rangeQuery = (r: RangeState) => (r.preset === 'custom' ? `range=custom&from=${r.from}&to=${r.to}` : `range=${r.preset}`);
export function DateRange({ value, onChange }: { value: RangeState; onChange: (r: RangeState) => void }) {
  return <div className="flex flex-wrap items-center gap-2">
    <Select className="w-40" value={value.preset} onChange={(e) => onChange({ ...value, preset: e.target.value as RangeState['preset'] })} aria-label="Date range">
      <option value="today">Today</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="custom">Custom range</option>
    </Select>
    {value.preset === 'custom' && <><Input type="date" className="w-40" value={value.from} max={value.to} onChange={(e) => onChange({ ...value, from: e.target.value })} aria-label="From" />
      <Input type="date" className="w-40" value={value.to} min={value.from} onChange={(e) => onChange({ ...value, to: e.target.value })} aria-label="To" /></>}
  </div>;
}
export const defaultRange = (): RangeState => { const d = new Date().toISOString().slice(0, 10); return { preset: '30d', from: new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10), to: d }; };
