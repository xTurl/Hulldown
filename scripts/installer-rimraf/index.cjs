const { rm, rmSync } = process.getBuiltinModule('node:fs');

// temp only removes individual tracked paths, asynchronously or on process exit.
function options({ maxBusyTries }) {
  return { recursive: true, force: true, maxRetries: maxBusyTries };
}

module.exports = (path, opts, callback) => rm(path, options(opts), callback);
module.exports.sync = (path, opts) => rmSync(path, options(opts));
