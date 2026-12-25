'use strict';

importScripts('websites.js');

// Share the settings lock so a restore cannot overwrite a concurrent save.
const restore = () => navigator.locks.request('unreel-changes', Websites.restore);
chrome.runtime.onInstalled.addListener(restore);
chrome.runtime.onStartup.addListener(restore);
