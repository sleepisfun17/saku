// Memory settings for the local server. It grows in small steps, so it uses about half the memory or less while in use,
// and pages take slightly longer. Don't set a fixed limit (--max-old-space-size): restoring a large backup would hit it
// and stop Saku. scripts/prepare.mjs checks that Electron still accepts these, because an unknown flag stops the server.
module.exports = ["--heap-growing-percent=20", "--max-semi-space-size=4"];
