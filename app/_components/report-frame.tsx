/**
 * E-posta raporunu panel içinde gösterir. Rapor kendi HTML belgesidir; iframe'de yalıtılır
 * (betik çalışamaz) ve içindeki bağlantılar yeni sekmede açılır.
 */
export function ReportFrame({ html, title }: { html: string; title: string }) {
  const doc = html.replace(/<head>/i, '<head><base target="_blank">');
  return (
    <iframe
      title={title}
      srcDoc={doc}
      sandbox="allow-popups allow-popups-to-escape-sandbox"
      className="block h-[78vh] min-h-[480px] w-full rounded-xl border border-line bg-white"
    />
  );
}
