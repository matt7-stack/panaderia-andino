'use strict';
// Deterministic, guarded transformation for the large application bundle.
function patchBackupHistory(source) {
  const edits = [
    ["    if (item?.scope === 'operational' && Number(item.version) === 2) return { key:'operational', title:'Operativo completo · 23 tablas', restore:'Restaurar datos operativos', compatible:true };", `    if (item?.scope === 'operational' && Number(item.version) === 2) {
      if (item.schema_compatibility === 'compatible') return { key:'operational', title:'Operativo completo · 23 tablas · Compatible', restore:'Restaurar datos operativos', compatible:true };
      if (item.schema_compatibility === 'requires_conversion') return { key:'operational', title:'Operativo completo · Requiere conversión de esquema', restore:'Requiere conversión', compatible:false };
      return { key:'operational', title:'Operativo completo · Compatibilidad no confirmada', restore:'Restauración bloqueada', compatible:false };
    }`],
    ["    if (item?.scope === 'legacy' && Number(item.version) === 1) return { key:'legacy', title:'Antiguo · Panel general parcial', restore:'Restaurar panel general', compatible:true };", `    if (item?.scope === 'legacy' && Number(item.version) === 1) {
      if (item.schema_compatibility === 'legacy') return { key:'legacy', title:'Antiguo · Panel general parcial', restore:'Restaurar panel general', compatible:true };
      return { key:'legacy', title:'Antiguo · Compatibilidad no confirmada', restore:'Restauración bloqueada', compatible:false };
    }`],
    ["escapeHTML(item.version ?? '') + '\" data-backup-unsupported=\"'", "escapeHTML(item.version ?? '') + '\" data-backup-schema-compatibility=\"' + escapeHTML(item.schema_compatibility ?? '') + '\" data-backup-unsupported=\"'"],
    ["const scope = adminBackupScope({scope:button.dataset.backupScope,version:button.dataset.backupVersion});", "const scope = adminBackupScope({scope:button.dataset.backupScope,version:button.dataset.backupVersion,schema_compatibility:button.dataset.backupSchemaCompatibility});"],
    ["if (!scope.compatible) { notify('Esta versión de respaldo no es compatible con la restauración actual. Podés descargarla para su revisión.'); return; }", "if (button.disabled || button.dataset.backupUnsupported === 'true' || !scope.compatible) { notify('La compatibilidad de este respaldo no está confirmada o requiere conversión. Podés descargarlo para su revisión.'); return; }"]
  ];
  let output = source;
  for (const [before, after] of edits) {
    const oldCount = output.split(before).length - 1;
    const newCount = output.split(after).length - 1;
    if (oldCount === 0 && newCount === 1) continue;
    if (oldCount !== 1 || newCount !== 0) throw new Error('Unexpected backup history anchor: ' + before.slice(0, 90));
    output = output.replace(before, () => after);
  }
  return output;
}

module.exports = { patchBackupHistory };
if (require.main === module) {
  const fs = require('node:fs');
  const path = require('node:path');
  const file = path.resolve(__dirname, '../app.bundle.html');
  const before = fs.readFileSync(file, 'utf8');
  const after = patchBackupHistory(before);
  if (after !== before) fs.writeFileSync(file, after, 'utf8');
  console.log('Backup history compatibility: verified');
}
