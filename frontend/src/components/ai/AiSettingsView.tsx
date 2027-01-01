import React, { useEffect, useState } from 'react';
import { aiAPI } from '../../utils/api-service';
import { errorMessage } from '../../utils/api';
import { AiSettings } from '../../utils/aiReplies';
import { Labeled } from '../AssetFields';
import { Button, Spinner } from '../common';
import { inputClass } from '../itineraries/CatalogTable';

export const AiSettingsView: React.FC = () => {
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [limit, setLimit] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const show = (data: AiSettings) => { setSettings(data); setLimit(String(data.monthlyLimit)); };
  useEffect(() => { aiAPI.settings().then(({ data }) => show(data)).catch((failure) => setError(errorMessage(failure, 'Could not load the settings.'))); }, []);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!settings || saving) return;
    setSaving(true);
    setMessage('');
    setError('');
    try {
      show((await aiAPI.saveSettings({ enabled: settings.enabled, model: settings.model, monthlyLimit: Number(limit) })).data);
      setMessage('Saved.');
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  };
  if (!settings) return error ? <p role="alert" className="text-rose-700">{error}</p> : <Spinner />;
  return (
    <form onSubmit={save} className="max-w-xl space-y-5">
      <p>{settings.connected
        ? `Connected to Claude. This month: ${settings.usage.drafts} replies, about $${settings.usage.cost.toFixed(2)}.`
        : 'Not connected yet. In Railway, add a variable named ANTHROPIC_API_KEY with the key from your Claude Console account. Never send the key in a chat.'}</p>
      <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={settings.enabled} onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })} /> The AI may write replies</label>
      <Labeled label="Claude model"><select className={inputClass} value={settings.model} onChange={(e) => setSettings({ ...settings, model: e.target.value })}>{settings.models.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}</select></Labeled>
      <Labeled label="Budget for one month, in US dollars"><input className={inputClass} type="number" min={0} max={1000} step="0.5" required value={limit} onChange={(e) => setLimit(e.target.value)} /></Labeled>
      <p className="text-slate-500 dark:text-slate-400">When the budget is used, the AI stops until the next month. The cost here is an estimate. Your Claude Console account shows the exact amount.</p>
      <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
      {message && <p role="status" className="font-medium text-emerald-800 dark:text-emerald-300">{message}</p>}
      {error && <p role="alert" className="text-rose-700 dark:text-rose-400">{error}</p>}
    </form>
  );
};
