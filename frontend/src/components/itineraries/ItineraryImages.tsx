import React, { useEffect, useMemo, useState } from 'react';
import { ItineraryImage, findImages, imageUrl, itineraryImages, thumbUrl, whatsAppChatUrl } from '../../utils/itineraryImages';
import { Button, Modal } from '../common';
import { inputClass } from './CatalogTable';

const groups: Array<[ItineraryImage['group'], string]> = [['private', 'Private tours'], ['group', 'Group tours']];
const isPhone = () => window.matchMedia('(pointer: coarse)').matches;

// Browsers only copy PNG pictures. 2000 pixels stays sharp and small enough to paste.
const toPng = async (blob: Blob) => {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((png) => (png ? resolve(png) : reject(new Error('No picture'))), 'image/png'));
};

const ImageViewer: React.FC<{ item: ItineraryImage; phone: string; onPhone: (value: string) => void; onClose: () => void }> = ({ item, phone, onPhone, onClose }) => {
  const [file, setFile] = useState<File | null>(null);
  const [png, setPng] = useState<Blob | null>(null);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState('');
  const url = imageUrl(item);
  const fileName = `${item.title}.jpg`;

  // Made ready before the click: browsers only allow sharing and copying straight after one.
  useEffect(() => {
    let open = true;
    (async () => {
      const response = await fetch(url);
      if (!response.ok) throw new Error('Not found');
      const blob = await response.blob();
      if (!open) return;
      setFile(new File([blob], fileName, { type: 'image/jpeg' }));
      const copy = await toPng(blob).catch(() => null);
      if (open) setPng(copy);
    })().catch(() => { if (open) setMessage('The picture could not be loaded. Close it and try again.'); })
      .finally(() => { if (open) setReady(true); });
    return () => { open = false; };
  }, [url, fileName]);

  const canShare = Boolean(file) && typeof navigator.share === 'function' && Boolean(navigator.canShare?.({ files: [file as File] }));

  const download = () => {
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
  };
  const copy = async () => {
    if (!png || !navigator.clipboard?.write) return false;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      return true;
    } catch {
      return false;
    }
  };
  const share = async () => {
    try {
      await navigator.share({ files: [file as File], title: item.title });
      setMessage('');
    } catch (error: any) {
      if (error?.name !== 'AbortError') setMessage('This device could not share the picture. Download it instead.');
    }
  };
  const sendOnWhatsApp = async (event: React.FormEvent) => {
    event.preventDefault();
    const chat = whatsAppChatUrl(phone);
    if (!chat) {
      setMessage('Check the number. A number from outside Pakistan needs its country code, for example +44.');
      return;
    }
    const copied = !isPhone() && await copy();
    if (!copied) download();
    window.open(chat, '_blank', 'noopener,noreferrer');
    setMessage(copied
      ? 'The picture is copied. In the WhatsApp chat press Ctrl+V, then Send.'
      : 'The picture is downloaded. Attach it in the WhatsApp chat, then press Send.');
  };

  return (
    <Modal isOpen onClose={onClose} title={item.title} footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      <div className="grid gap-6 text-slate-900 md:grid-cols-[1fr_260px]">
        <div className="space-y-4 text-sm md:order-2">
          {canShare && isPhone() ? (
            <Button className="w-full" onClick={() => void share()}>Send picture</Button>
          ) : (
            <form className="space-y-2" onSubmit={(e) => void sendOnWhatsApp(e)}>
              <label className="block font-medium" htmlFor="image-phone">Customer's WhatsApp number</label>
              <input id="image-phone" type="tel" className={inputClass} placeholder="0300 1234567" value={phone} onChange={(e) => onPhone(e.target.value)} />
              <Button type="submit" className="w-full" disabled={!ready || !file || !phone.trim()}>Send on WhatsApp</Button>
            </form>
          )}
          <div className="flex flex-wrap gap-2">
            {canShare && !isPhone() && <Button size="sm" variant="secondary" onClick={() => void share()}>Share</Button>}
            {png && <Button size="sm" variant="secondary" onClick={() => void copy().then((done) => setMessage(done ? 'Picture copied.' : 'The picture could not be copied. Download it instead.'))}>Copy picture</Button>}
            <Button size="sm" variant="secondary" onClick={download}>Download</Button>
          </div>
          {message && <p role="status">{message}</p>}
        </div>
        <img src={url} alt={item.title} className="w-full border border-slate-200" />
      </div>
    </Modal>
  );
};

export const ItineraryImages: React.FC = () => {
  const [group, setGroup] = useState<ItineraryImage['group']>('private');
  const [search, setSearch] = useState('');
  const [phone, setPhone] = useState('');
  const [active, setActive] = useState<ItineraryImage | null>(null);
  const found = useMemo(() => findImages(group, search), [group, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {groups.map(([key, label]) => (
          <Button key={key} size="sm" variant={group === key ? 'primary' : 'secondary'} aria-pressed={group === key} onClick={() => setGroup(key)}>
            {label} ({itineraryImages.filter((item) => item.group === key).length})
          </Button>
        ))}
        <input type="search" aria-label="Search itinerary images" placeholder="Search, for example: Swat 5 days" className={`${inputClass} sm:ml-auto sm:max-w-xs`} value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {!found.length && <p className="text-sm text-slate-500">No itinerary images found.</p>}
      <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
        {found.map((item) => (
          <li key={item.file}>
            <button type="button" className="block h-full w-full overflow-hidden rounded-lg border border-slate-200 text-left hover:border-slate-400 dark:border-slate-700" onClick={() => setActive(item)}>
              <img src={thumbUrl(item)} alt="" loading="lazy" className="aspect-[3/4] w-full object-cover object-top" />
              <span className="block p-3 text-sm font-medium">{item.title}</span>
            </button>
          </li>
        ))}
      </ul>
      {active && <ImageViewer item={active} phone={phone} onPhone={setPhone} onClose={() => setActive(null)} />}
    </div>
  );
};
