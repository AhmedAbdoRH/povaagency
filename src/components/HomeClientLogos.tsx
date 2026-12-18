import { useEffect, useState, type CSSProperties } from 'react';
import './HomeClientLogos.css';
import { selectHomeClientLogos, type HomeClientLogo, type HomeClientRow } from '../data/homeClientLogos';
import { useLanguage } from '../hooks/useLanguage';
import { supabase } from '../lib/supabase';

const PAGE_SIZE = 250;

export default function HomeClientLogos() {
  const { language, t } = useLanguage();
  const [logos, setLogos] = useState<HomeClientLogo[]>([]);
  const [failedImages, setFailedImages] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const controller = new AbortController();

    async function loadLogos() {
      const rows: HomeClientRow[] = [];
      for (let offset = 0; !controller.signal.aborted; offset += PAGE_SIZE) {
        const { data, error } = await supabase.from('clients')
          .select('id, name, name_en, logo_url, image_url')
          .eq('is_active', true)
          .order('display_order', { ascending: true, nullsFirst: false })
          .order('created_at', { ascending: false })
          .order('id', { ascending: true })
          .range(offset, offset + PAGE_SIZE - 1)
          .abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error) {
          console.warn('Could not load home client logos:', error.message);
          return;
        }
        if (!data) return;
        rows.push(...data);
        if (data.length < PAGE_SIZE) break;
      }
      if (!controller.signal.aborted) setLogos(selectHomeClientLogos(rows));
    }

    void loadLogos();
    return () => controller.abort();
  }, []);

  const available = logos.filter(({ src }) => !failedImages.has(src));
  if (!available.length) return null;
  const rows = available.length >= 12
    ? [available.filter((_, index) => index % 2 === 0), available.filter((_, index) => index % 2 !== 0)]
    : [available];

  function renderLogo(logo: HomeClientLogo, decorative: boolean, key: string) {
    const { name, name_en, src } = logo;
    const label = (language === 'en' && name_en?.trim()) || name.trim();
    return (
      <li key={key} aria-hidden={decorative || undefined} className="home-client-rail__tile flex shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/[0.07] p-2.5" title={decorative ? undefined : label}>
        <img src={src} alt={decorative ? '' : label} decoding="async" width={104} height={104}
          className="aspect-square h-full w-auto max-w-full rounded-xl object-contain"
          onError={() => setFailedImages(current => current.has(src) ? current : new Set([...current, src]))} />
      </li>
    );
  }

  return (
    <section aria-labelledby="home-clients-heading" className="relative overflow-hidden bg-gradient-to-b from-[#1e3054] to-[#162341] py-10 text-white sm:py-14 lg:py-16">
      <header className="mx-auto mb-7 max-w-2xl px-4 text-center sm:mb-9">
        <span aria-hidden="true" className="mx-auto mb-4 block h-1 w-9 rounded-full bg-[#ec533a]" />
        <h2 id="home-clients-heading" className="text-3xl font-extrabold leading-tight sm:text-5xl">{t('homeClients.heading')}</h2>
        <p className="mt-3 text-sm leading-relaxed text-slate-200 sm:text-base">{t('homeClients.description')}</p>
      </header>

      <div className="grid gap-3 sm:gap-4">
        {rows.map((row, rowIndex) => {
          // Make each repeated segment at least as wide as the capped viewport,
          // even when only one or two logos have been added.
          const segmentLength = Math.ceil(12 / row.length) * row.length;
          const animate = available.length > 1;
          const segment = animate ? Array.from({ length: segmentLength }, (_, index) => row[index % row.length]) : row;
          return (
            <div key={rowIndex} className="home-client-rail mx-auto w-full max-w-[112rem] overflow-hidden focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white/40" dir="ltr" data-animate={animate} tabIndex={animate ? 0 : undefined}>
              <div className="home-client-rail__track" data-reverse={rowIndex === 1}
                style={{ '--cycle-duration': `${segment.length * 2.8}s` } as CSSProperties}>
                <ul role="list" className="home-client-rail__segment">
                  {segment.map((logo, index) => renderLogo(logo, index >= row.length, `${logo.id}-${index}`))}
                </ul>
                {animate && (
                  <ul aria-hidden="true" className="home-client-rail__segment home-client-rail__duplicate">
                    {segment.map((logo, index) => renderLogo(logo, true, `${logo.id}-${index}`))}
                  </ul>
                )}
              </div>
            </div>
          );
        })}
      </div>

    </section>
  );
}
