// Prioritas peran migrasi dan workflow tetap berlaku walau ada pemetaan khusus.
export function expectedRole(cfg, service, name) {
  if (/(^|\/)migrations?\//i.test(name)) return 'freya-dba';
  if (name.startsWith('.github/workflows/')) return 'kofi-ops';

  // Cari berkas lalu folder induknya. Segmen "ui" tidak mencakup "ui-kit".
  const paths = cfg.metrics?.path_agents ?? {};
  let key = service + '/' + name;
  while (key.length > service.length) {
    if (Object.hasOwn(paths, key)) return paths[key];
    key = key.slice(0, key.lastIndexOf('/'));
  }
  const services = cfg.metrics?.service_agents ?? {};
  return Object.hasOwn(services, service) ? services[service] : 'unknown';
}

// Kategori panggilan alat tulis, terpisah dari klasifikasi edit service yang berhasil.
export function writeCategory(pathname) {
  if (!pathname) return 'other';
  if (/(^|\/)(\.claude|\.git)(\/|$)|(^|\/)(harness\.config\.json|AGENTS\.md|CLAUDE\.md)$/.test(pathname)) return 'metadata';
  if (/(^|\/)docs\/|\.(mdx?|rst|adoc)$/i.test(pathname)) return 'documentation';
  if (/\.(?:[cm]?[jt]sx?|vue|svelte|php|go|py|rb|rs|java|kt[s]?|swift|dart|c|cpp|cs|h|sh|ps1|sql|html?|[sc]ss|less|scala|lua|exs?)$/i.test(pathname)) return 'source';
  if (/\.(?:json|ya?ml|toml|ini|xml|lock|properties)$/i.test(pathname) || /(^|\/)(?:Dockerfile|Makefile)$/.test(pathname)) return 'metadata';
  return 'other';
}
