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
