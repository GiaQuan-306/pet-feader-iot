const path = require('node:path');

// Run with a dedicated --userDir; persistent context is stored under that directory.
module.exports = {
    uiHost: '127.0.0.1',
    uiPort: 1880,
    flowFile: path.join(__dirname, 'flows.json'),
    contextStorage: {
        default: {module: 'localfilesystem', config: {flushInterval: 1}}
    }
};
