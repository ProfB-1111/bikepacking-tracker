// Failures that are correct behaviour with the mock's settings.
export const NORMAL_FAILS = [
  /\/admin\/build-maps.* 501|501 .*\/admin\/build-maps/, // no GITHUB_TOKEN set on the mock Worker
  /404 .*\/tiles\//, // no offline map built yet (the "offline-maps" release doesn't exist)
];
export const NORMAL_CONSOLE = [/Failed to load resource: the server responded with a status of (404|501)/];

// Evan's tracker only: the setup guide there is a preview copy of the kit's, and its
// "Check" step reads site/settings.js, which only the kit has.
export const TRACKER_GUIDE_FAILS = [/404 .*\/site\/settings\.js/];

// Known issues the tests found in Evan's tracker, allowed until fixed. Empty now.
export const TRACKER_KNOWN = [];
