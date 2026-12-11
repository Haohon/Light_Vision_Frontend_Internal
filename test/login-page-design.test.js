import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/*
 * User, 9 Dec 2026, on login mockup B: "i want thi design, but the word like
 * keeping kauala lumpurs etc. use back our current login word". So the page
 * has the lamp-post street on the left and a light form on the right, and
 * keeps every word the old login page used.
 */

const readSource = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const page = readSource('src/components/LoginPage.jsx');
const scene = readSource('src/components/LoginStreetScene.jsx');
// JSX splits long sentences over lines; compare the words, not the wrapping.
const words = page.replace(/\s+/g, ' ');
// The code without its comments (the header comment names the theme classes).
const code = page.replace(/\/\*[\s\S]*?\*\//g, '');

test('login page keeps the current wording', () => {
  for (const text of [
    'Authorized access',
    'One secure workspace for the city&apos;s{\' \'} <span className="text-[#fcd34d]">lighting</span> network.',
    'Monitor lantern health, coordinate maintenance, and respond to incidents across Kuala Lumpur.',
    "'Welcome back' : 'Create an account'",
    "'Sign in to continue' : 'Register for access'",
    "'Enter your username and password.'",
    "'Choose a unique username and a secure password.'",
    'placeholder="Your username"',
    'placeholder="At least 8 characters"',
    'placeholder="Repeat your password"',
    "'Need an account?' : 'Already registered?'",
    'Dewan Bandaraya Kuala Lumpur · Operational monitoring system',
  ]) {
    assert.ok(words.includes(text), `still says: ${text}`);
  }
});

test("login page does not use the mockup's sample wording", () => {
  for (const text of ['Keeping Kuala Lumpur', 'every night', 'Sign in to LightVision', 'aiman']) {
    assert.ok(!words.includes(text), `does not say: ${text}`);
  }
});

test('login page has the street scene on the left and the light form on the right', () => {
  assert.match(page, /import LoginStreetScene from '\.\/LoginStreetScene';/);
  assert.match(page, /<aside className="[^"]*hidden[^"]*lg:block[^"]*lg:w-\[54%\]/);
  assert.match(page, /<LoginStreetScene className="absolute inset-0 h-full w-full" \/>/);
  assert.match(page, /<div className="login-page min-h-screen bg-\[#f8fafc\]/);
  assert.match(page, /bg-\[linear-gradient\(180deg,#fcd34d,#fbbf24\)\]/, 'yellow Sign in button');
});

test('the scene draws five glowing lamp posts and is hidden from screen readers', () => {
  assert.equal(scene.match(/\{ x: \d+, top: \d+, size: [\d.]+ \}/g)?.length, 5);
  assert.match(scene, /aria-hidden="true"/);
  assert.match(scene, /<circle cx=\{bulbX\}[^>]*fill="url\(#login-bulb\)"/);
});

test('the heading stays readable: fixed colours, no theme repainting', () => {
  // theme-light (src/index.css) repaints these classes, which hid the old heading.
  assert.doesNotMatch(code, /theme-light|theme-dark|useUiStore\(\(state\) => state\.theme\)/);
  assert.doesNotMatch(code, /\btext-white\b|\btext-slate-[345]00\b|\bbg-slate-9\d\d\b|\bdark:/);
  assert.match(page, /<h2 className="[^"]*text-\[#0f172a\]/);
  assert.match(page, /<h1 className="[^"]*text-\[#f8fafc\]/);
});

test('signing in and registering work as before', () => {
  assert.match(page, /mode === 'login' \? signIn\(payload\) : registerAccount\(payload\)/);
  assert.match(page, /setPage\('map', \{ replace: true \}\)/);
  assert.match(page, /setFormError\('Passwords do not match\.'\)/);
  assert.match(page, /aria-label=\{showPassword \? 'Hide password' : 'Show password'\}/);
});

test('the login page alone is bold; the rest of the app stays regular weight', () => {
  const css = readSource('src/index.css');
  assert.match(css, /body \.login-page \.font-extrabold \{\s*font-weight: 800 !important;/);
  assert.match(css, /body \.login-page \.font-semibold \{\s*font-weight: 600 !important;/);
  // The app-wide rule that makes everything else regular weight is untouched.
  assert.match(css, /\.font-extrabold,[\s\S]*?\) \{\s*font-weight: 400 !important;/);
  // Inter's bold weights come with the login page and go when it closes.
  assert.match(code, /Inter:wght@600;700;800/);
  assert.match(code, /document\.head\.appendChild\(link\);\s*return \(\) => link\.remove\(\);/);
  assert.match(readSource('index.html'), /family=Inter:wght@400&/);
});
