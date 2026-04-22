import React, { useRef, useState } from 'react';
import { runJob } from '../api';

interface Props {
  onJobCreated: (jobId: string, accountName: string) => void;
}

const MAX_PDF = 20 * 1024 * 1024;
const MAX_LOGO = 5 * 1024 * 1024;

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function NewRequestForm({ onJobCreated }: Props) {
  const [accountName, setAccountName] = useState('');
  const [execSponsor, setExecSponsor] = useState('');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState('');
  const [loading, setLoading] = useState(false);
  const pdfRef = useRef<HTMLInputElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (!accountName.trim()) e.accountName = 'Account name is required';
    if (!execSponsor.trim()) e.execSponsor = 'Exec sponsor is required';
    if (!pdfFile) e.pdf = 'Account plan PDF is required';
    else if (pdfFile.size > MAX_PDF) e.pdf = 'PDF exceeds 20 MB limit';
    if (!logoFile) e.logo = 'Logo is required';
    else if (logoFile.size > MAX_LOGO) e.logo = 'Logo exceeds 5 MB limit';
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function handleSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    if (!validate()) return;
    setLoading(true);
    setSubmitError('');
    try {
      const [pdf_base64, logo_base64] = await Promise.all([
        fileToBase64(pdfFile!),
        fileToBase64(logoFile!),
      ]);
      const { job_id } = await runJob({
        account_name: accountName,
        exec_sponsor: execSponsor,
        pdf_base64,
        logo_base64,
      });
      const submittedAccountName = accountName;
      setAccountName(''); setExecSponsor(''); setPdfFile(null); setLogoFile(null);
      if (pdfRef.current) pdfRef.current.value = '';
      if (logoRef.current) logoRef.current.value = '';
      onJobCreated(job_id, submittedAccountName);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unexpected error');
    } finally {
      setLoading(false);
    }
  }

  const s = styles;
  return (
    <form onSubmit={handleSubmit} style={s.card}>
      <div style={s.grid}>
        <div style={s.group}>
          <label style={s.label}>Account Name</label>
          <input style={s.input} placeholder="e.g. Acme Corp" value={accountName} onChange={e => setAccountName(e.target.value)} />
          {errors.accountName && <span style={s.err}>{errors.accountName}</span>}
        </div>
        <div style={s.group}>
          <label style={s.label}>Exec Sponsor</label>
          <input style={s.input} placeholder="e.g. Jane Doe" value={execSponsor} onChange={e => setExecSponsor(e.target.value)} />
          {errors.execSponsor && <span style={s.err}>{errors.execSponsor}</span>}
        </div>
      </div>
      <div style={s.uploadRow}>
        <div style={s.group}>
          <label style={s.label}>Account Plan (PDF)</label>
          <div style={s.zone} onClick={() => pdfRef.current?.click()} tabIndex={0} role="button" aria-label="Upload account plan PDF" onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && pdfRef.current?.click()}>
            <span style={{ fontSize: 22 }}>📄</span>
            <span style={s.zoneLabel}>{pdfFile ? pdfFile.name : 'Click to upload PDF'}</span>
            <span style={s.zoneHint}>Max 20 MB</span>
          </div>
          <input ref={pdfRef} type="file" accept=".pdf" style={{ display: 'none' }} onChange={e => setPdfFile(e.target.files?.[0] ?? null)} />
          {errors.pdf && <span style={s.err}>{errors.pdf}</span>}
        </div>
        <div style={s.group}>
          <label style={s.label}>Logo</label>
          <div style={s.zone} onClick={() => logoRef.current?.click()} tabIndex={0} role="button" aria-label="Upload logo image" onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && logoRef.current?.click()}>
            <span style={{ fontSize: 22 }}>🖼️</span>
            <span style={s.zoneLabel}>{logoFile ? logoFile.name : 'Click to upload PNG / SVG'}</span>
            <span style={s.zoneHint}>Max 5 MB</span>
          </div>
          <input ref={logoRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={e => setLogoFile(e.target.files?.[0] ?? null)} />
          {errors.logo && <span style={s.err}>{errors.logo}</span>}
        </div>
      </div>
      {submitError && <div role="alert" style={{ marginTop: 12, fontSize: 12, color: '#f43f5e', textAlign: 'right' }}>{submitError}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
        <button type="submit" style={s.btn} disabled={loading}>
          {loading ? 'Submitting…' : 'Run Pipeline →'}
        </button>
      </div>
    </form>
  );
}

const styles: Record<string, React.CSSProperties> = {
  card: { background: '#0d0d1f', border: '1px solid #1e1e35', borderRadius: 14, padding: '22px 24px' },
  grid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 },
  group: { display: 'flex', flexDirection: 'column', gap: 6 },
  label: { fontSize: 11, fontWeight: 600, color: '#ffffff', letterSpacing: '.04em' },
  input: { background: '#08081a', border: '1px solid #1e1e35', borderRadius: 8, padding: '9px 13px', fontSize: 13, color: '#ffffff', outline: 'none' },
  uploadRow: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginTop: 14 },
  zone: { background: '#08081a', border: '1px dashed #1e1e35', borderRadius: 8, padding: 18, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, cursor: 'pointer' },
  zoneLabel: { fontSize: 12, color: '#ffffff' },
  zoneHint: { fontSize: 10, color: '#2e2e52' },
  err: { fontSize: 11, color: '#f43f5e' },
  btn: { background: 'linear-gradient(135deg,#7c3aed,#6d28d9)', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 22px', fontSize: 13, fontWeight: 600, cursor: 'pointer' },
};
