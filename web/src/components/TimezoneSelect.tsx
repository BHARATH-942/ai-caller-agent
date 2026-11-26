import { Select } from './ui';
const ZONES: string[] = (Intl as any).supportedValuesOf ? (Intl as any).supportedValuesOf('timeZone') : ['UTC', 'Asia/Kolkata'];
export function TimezoneSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const list = ZONES.includes(value) ? ZONES : [value, ...ZONES];
  return <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Timezone">{list.map((z) => <option key={z} value={z}>{z}</option>)}</Select>;
}
