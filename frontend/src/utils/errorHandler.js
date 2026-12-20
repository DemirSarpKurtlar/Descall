/**
 * Centralized Error Handling System for Descall
 * Captures all frontend errors and sends them to admin logs
 */

import { clientErrorReportUrl } from '../config/api.js';
import { getToken } from '../lib/storage.js';
import { errorReportsEnabled } from '../lib/privacyPrefs.js';
import { rejectionError } from './rejectionReason.js';

// Error buffer to prevent duplicate errors
const errorBuffer = new Map();
const ERROR_BUFFER_TIME = 5000; // 5 seconds
const ERROR_RATE_LIMIT = 10; // Max 10 errors per minute
let errorCount = 0;
let errorWindowStart = Date.now();

/**
 * Check if we're being rate limited
 */
function isRateLimited() {
  const now = Date.now();
  if (now - errorWindowStart > 60000) {
    // Reset window
    errorCount = 0;
    errorWindowStart = now;
  }
  errorCount++;
  return errorCount > ERROR_RATE_LIMIT;
}

/**
 * Generate unique error signature
 */
function getErrorSignature(error) {
  const stack = error.stack || '';
  const message = error.message || '';
  return `${message}_${stack.split('\n')[0]}`;
}

/**
 * Check if error is duplicate (sent recently)
 */
function isDuplicate(error) {
  const signature = getErrorSignature(error);
  const lastSeen = errorBuffer.get(signature);
  const now = Date.now();
  
  if (lastSeen && now - lastSeen < ERROR_BUFFER_TIME) {
    return true;
  }
  
  errorBuffer.set(signature, now);
  
  // Cleanup old entries
  errorBuffer.forEach((timestamp, key) => {
    if (now - timestamp > ERROR_BUFFER_TIME) {
      errorBuffer.delete(key);
    }
  });
  
  return false;
}

/**
 * Get browser and system information
 */
function getSystemInfo() {
  return {
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    language: navigator.language,
    screenResolution: `${window.screen.width}x${window.screen.height}`,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    url: window.location.href,
    referrer: document.referrer,
    timestamp: new Date().toISOString(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

/**
 * Get current user info
 */
async function getUserInfo() {
  try {
    const raw = localStorage.getItem('descall_user');
    const user = raw && raw !== 'null' ? JSON.parse(raw) : null;
    return {
      id: user?.id || 'anonymous',
      username: user?.username || 'Unknown',
      email: user?.email || null,
      ip: user?.lastIp || null,
      session: user?.sessionId || null,
    };
  } catch (e) {
    return {
      id: 'anonymous',
      username: 'Unknown',
      email: null,
      ip: null,
      session: null,
    };
  }
}

/**
 * Categorize error type
 */
function categorizeError(error) {
  const message = (error.message || '').toLowerCase();
  const stack = (error.stack || '').toLowerCase();
  
  if (message.includes('network') || message.includes('fetch') || message.includes('xhr')) {
    return { type: 'network', severity: 'warning' };
  }
  if (message.includes('permission') || message.includes('denied') || message.includes('unauthorized')) {
    return { type: 'auth', severity: 'warning' };
  }
  if (message.includes('undefined') || message.includes('null') || message.includes('is not defined') || message.includes('cannot read')) {
    return { type: 'runtime', severity: 'error' };
  }
  if (message.includes('memory') || message.includes('heap') || message.includes('out of memory')) {
    return { type: 'system', severity: 'critical' };
  }
  if (message.includes('syntax') || message.includes('unexpected token')) {
    return { type: 'syntax', severity: 'critical' };
  }
  if (stack.includes('react') || stack.includes('component')) {
    return { type: 'ui', severity: 'error' };
  }
  if (stack.includes('webrtc') || stack.includes('rtc') || stack.includes('media')) {
    return { type: 'webrtc', severity: 'error' };
  }
  
  return { type: 'unknown', severity: 'error' };
}

/**
 * App version for error reports: a shell-provided string when there is one, else the version
 * this bundle was built as (the desktop apps ship their own bundle, so that is the installed
 * version). The preload only has the async getVersion(), so every report used to arrive with
 * app_version null and old installs could not be told apart from current ones.
 */
function appVersion() {
  try {
    const v = window.electronAPI?.appVersion ?? window.electronAPI?.version ?? null;
    if (typeof v === 'string' && v) return v.slice(0, 32);
  } catch {
    /* fall through */
  }
  return typeof __DESCALL_VERSION__ !== 'undefined' && __DESCALL_VERSION__ ? String(__DESCALL_VERSION__).slice(0, 32) : null;
}

/**
 * Send error to backend
 */
async function sendToBackend(errorData) {
  try {
    const response = await fetch(clientErrorReportUrl(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${getToken() || ''}`
      },
      body: JSON.stringify({
        message: errorData.message,
        stack: errorData.stack,
        componentStack: errorData.component,
        url: errorData.url,
        userAgent: errorData.userAgent,
        timestamp: errorData.timestamp,
        userId: errorData.userId,
        username: errorData.username,
        severity: errorData.severity || 'error',
        source: errorData.type || 'frontend',
        appVersion: appVersion(),
      }),
    });
    
    if (!response.ok) {
      console.error('[ErrorHandler] Failed to send error:', response.status);
    } else {
      console.log('[ErrorHandler] Error reported successfully');
    }
  } catch (e) {
    // Silent fail - don't cause infinite loop
    console.error('[ErrorHandler] Failed to report error:', e);
  }
}

/**
 * Main error capture function
 */
export async function captureError(error, context = {}) {
  // Ayarlar › Gizlilik › "Hata raporlarını gönder" off: nothing leaves the device.
  if (!errorReportsEnabled()) return;
  // Rate limiting
  if (isRateLimited()) {
    console.warn('[ErrorHandler] Rate limited, skipping error');
    return;
  }
  
  // Duplicate check
  if (isDuplicate(error)) {
    console.log('[ErrorHandler] Duplicate error, skipping');
    return;
  }
  
  const systemInfo = getSystemInfo();
  const userInfo = await getUserInfo();
  const { type, severity } = categorizeError(error);
  
  const errorData = {
    // Error details
    message: error.message,
    name: error.name,
    stack: error.stack,
    type,
    severity,
    
    // Context
    component: context.component || null,
    action: context.action || null,
    additionalData: context.data || null,
    
    // User info
    userId: userInfo.id,
    username: userInfo.username,
    userEmail: userInfo.email,
    userIp: userInfo.ip,
    sessionId: userInfo.session,
    
    // System info
    userAgent: systemInfo.userAgent,
    platform: systemInfo.platform,
    language: systemInfo.language,
    screenResolution: systemInfo.screenResolution,
    viewport: systemInfo.viewport,
    url: systemInfo.url,
    referrer: systemInfo.referrer,
    timezone: systemInfo.timezone,
    
    // Timestamp
    timestamp: systemInfo.timestamp,
    clientTimestamp: Date.now(),
  };
  
  // Log locally
  console.error('[ErrorHandler] Captured error:', errorData);
  
  // Send to backend
  await sendToBackend(errorData);
  
  return errorData;
}

/**
 * Initialize global error handlers
 */
export function initErrorHandlers() {
  // Global error handler
  window.addEventListener('error', (event) => {
    event.preventDefault();
    captureError(event.error || new Error(event.message), {
      component: event.filename,
      action: 'global_error',
      data: {
        line: event.lineno,
        col: event.colno,
        filename: event.filename,
      },
    });
  });
  
  // Unhandled promise rejection handler
  window.addEventListener('unhandledrejection', (event) => {
    event.preventDefault();
    const { error, skip } = rejectionError(event.reason);
    if (skip) return;

    captureError(error, {
      action: 'unhandled_promise_rejection',
    });
  });
  
  // React error handler (will be set up by ErrorBoundary)
  window.__REACT_ERROR_HANDLER__ = (error, errorInfo) => {
    captureError(error, {
      component: errorInfo?.componentStack,
      action: 'react_error_boundary',
      data: errorInfo,
    });
  };
  
  console.log('[ErrorHandler] Global error handlers initialized');
}

/**
 * Manual error reporting
 */
export function reportError(message, context = {}) {
  const error = new Error(message);
  return captureError(error, context);
}

/**
 * Wrap async function with error handling
 */
export function withErrorHandling(fn, context = {}) {
  return async (...args) => {
    try {
      return await fn(...args);
    } catch (error) {
      await captureError(error, {
        ...context,
        action: fn.name || 'anonymous_function',
        data: { args },
      });
      throw error;
    }
  };
}

export default {
  captureError,
  initErrorHandlers,
  reportError,
  withErrorHandling,
};

// ---- global reporting (installed after first paint from main.jsx) ----------------------

// Browser / extension noise that says nothing about Descall.
const NOISE = /ResizeObserver loop|^Script error\.?$|AbortError|The operation was aborted|chrome-extension:|moz-extension:|safari-extension:|Load failed|Failed to fetch|NetworkError|net::ERR_/i;
const SESSION_CAP = 20;
const seenThisSession = new Set();
let installed = false;

function worthReporting(error) {
  const message = String(error?.message || error || '');
  const stack = String(error?.stack || '');
  if (!message || NOISE.test(message) || NOISE.test(stack.split('\n')[1] || '')) return false;
  if (categorizeError(error).type === 'network') return false;
  const sig = getErrorSignature(error);
  if (seenThisSession.has(sig) || seenThisSession.size >= SESSION_CAP) return false;
  seenThisSession.add(sig);
  return true;
}

/**
 * Report uncaught errors and unhandled rejections to /api/errors (admin > Error logs).
 * Unlike initErrorHandlers it leaves the console output alone (no preventDefault), skips
 * network and extension noise, and sends each distinct error at most once per session.
 */
export function installGlobalErrorReporting() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (event) => {
    const error = event.error || new Error(event.message);
    if (!worthReporting(error)) return;
    captureError(error, { component: event.filename, action: 'global_error' });
  });
  window.addEventListener('unhandledrejection', (event) => {
    // An Event as the reason used to arrive as "[object Event]" (rejectionReason.js).
    const { error, skip } = rejectionError(event.reason);
    if (skip || !worthReporting(error)) return;
    captureError(error, { action: 'unhandled_promise_rejection' });
  });
  // Desktop shell errors (electronAPI.onMainError: a Rust panic, a WebView2 crash, the crash
  // file of the previous run) reached Sentry only, never Error logs: a desktop app that died
  // left nothing there. The Tauri shim replays the ones that came before this subscribes.
  // The Tauri shell (4.2.3+) posts its own to Error logs and marks them `reported`: those are
  // not sent a second time. Electron's (and older shells') still go from here.
  try {
    window.electronAPI?.onMainError?.((s) => {
      if (!s || !s.message || s.reported === true) return;
      reportHandled(`[desktop-main] ${String(s.kind || 'error')}: ${String(s.name || 'Error')}: ${String(s.message)}`, { severity: 'error', source: 'desktop-main' });
    });
  } catch {
    /* older shell */
  }
}

/** A handled failure worth seeing in Error logs (e.g. a Descall+ action that failed). */
export function reportHandled(message, { severity = 'warning', source = 'handled' } = {}) {
  if (!errorReportsEnabled()) return;
  const error = new Error(String(message).slice(0, 500));
  if (!worthReporting(error)) return;
  if (isRateLimited()) return;
  const info = getSystemInfo();
  sendToBackend({ message: error.message, stack: null, component: null, url: info.url, userAgent: info.userAgent, timestamp: info.timestamp, severity, type: source });
}
