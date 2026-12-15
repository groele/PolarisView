// File schema revisions are independent of the extension version.
(() => {
  const revisions = Object.freeze({
    polarisview_project: 10,
    polarisview_archive_bundle: 10,
    polarisview_raman_snapshot: 10,
    polarisview_data_snapshot: 10,
    polarisview_single_snapshot: 10,
  });
  function requireSnapshot(value, section = false) {
    const type = value?.type;
    if (value?.app !== 'PolarisView' || !Object.hasOwn(revisions, type) ||
        value.schemaVersion !== revisions[type] ||
        !(section ? ['polarisview_raman_snapshot','polarisview_data_snapshot','polarisview_single_snapshot'] :
          ['polarisview_project','polarisview_single_snapshot','polarisview_archive_bundle']).includes(type))
      throw new Error('项目类型或格式版本不受支持。请使用当前格式的项目或重新导入原始数据。');
  }
  globalThis.PolarisFormats = Object.freeze({revisions, requireSnapshot, recipeVersion: 10});
})();
