// electron-installer-common promisifies this callback to locate app resources and .deb files.
module.exports = process.getBuiltinModule('node:fs').glob;
