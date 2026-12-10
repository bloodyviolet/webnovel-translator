(() => {
  const BLOCKS = new Set(['P', 'DIV', 'ARTICLE', 'SECTION', 'LI', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'PRE', 'SENTENCE']);
  const CHAPTER_ROOTS = '#chapter-content,#chapter-body,.chapter-content,.chapter-body,.reading-content,.read-content,.novel-text';
  const EXCLUDED = '[data-wnt-ui],script,style,noscript,nav,header,footer,aside,button,input,textarea,select,[hidden],[aria-hidden="true"],[role~="navigation"],[role~="complementary"],[role~="contentinfo"],[role~="banner"]';
  function visible(el) {
    if (!(el instanceof Element) || el.closest(EXCLUDED)) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0;
  }
  function bidutuijianChapter() {
    if (!/^(?:www\.)?bidutuijian\.com$/i.test(location.hostname) || !/^\/books\/[^/]+\/[^/]+\.html$/i.test(location.pathname)) return null;
    const root = document.getElementById('main');
    const title = root?.querySelector(':scope > h1#myheader');
    if (!title) return null;
    const sections = Array.from(root.querySelectorAll(':scope > div.main1'));
    const isNavigation = section => section.querySelector(':scope > p.nav') !== null;
    const top = sections.findIndex(isNavigation), bottom = sections.findLastIndex(isNavigation);
    if (top < 0 || bottom <= top) return null;
    const bodies = sections.slice(top + 1, bottom).filter(section => section.querySelector(':scope > p:not(.nav)') && visible(section));
    return bodies.length === 1 ? { root, title, body: bodies[0] } : null;
  }
  // Read text nodes exactly once. Never write innerHTML or replace source nodes.
  function paragraphs(root) {
    const result = [];
    let buffer = '', nodes = [], hasLinkText = false, hasWordsOutsideLinks = false;
    const flush = () => {
      const text = buffer.trim();
      // A row of links and separators is page furniture. Keep links inside prose.
      if (text && (!hasLinkText || hasWordsOutsideLinks)) result.push({ text, nodes });
      buffer = ''; nodes = []; hasLinkText = false; hasWordsOutsideLinks = false;
    };
    function walk(node, insideLink) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.nodeValue;
        buffer += text;
        nodes.push(node);
        if (insideLink) hasLinkText ||= Boolean(text.trim());
        else hasWordsOutsideLinks ||= /[\p{L}\p{M}\p{N}]/u.test(text);
        return;
      }
      if (!(node instanceof Element) || !visible(node)) return;
      if (node.tagName === 'BR') { flush(); return; }
      const block = BLOCKS.has(node.tagName) || node.matches('.sentence');
      if (block) flush();
      const linked = insideLink || node.matches('a[href]');
      for (const child of node.childNodes) walk(child, linked);
      if (block) flush();
    }
    const chapter = bidutuijianChapter();
    if (chapter && root.contains(chapter.body)) {
      if (root.contains(chapter.title)) walk(chapter.title, false);
      walk(chapter.body, false);
    } else walk(root, Boolean(root.closest('a[href]')));
    flush();
    return result;
  }
  function bestRoot(candidates) {
    let best = null, score = -Infinity;
    for (const el of Array.from(candidates).filter(visible).slice(0, 150)) {
      const text = el.innerText || ''; if (text.length < 100) continue;
      const links = Array.from(el.querySelectorAll('a')).slice(0, 300).reduce((sum, a) => sum + (a.innerText || '').length, 0);
      if (links / text.length > 0.25) continue;
      const penalty = el.querySelectorAll('nav,aside,footer,[id*="comment"],[class*="comment"]').length * 1000;
      const value = Math.min(text.length, 50000) - penalty;
      if (value > score) { best = el; score = value; }
    }
    return best;
  }
  function findRoot(selector, cached) {
    if (selector) {
      try { const selected = document.querySelector(selector); if (selected && visible(selected) && selected.innerText.trim().length >= 20) return selected; } catch {}
    }
    const chapter = bidutuijianChapter();
    if (chapter) return chapter.root;
    if (cached?.isConnected && visible(cached) && cached.innerText.trim().length > 100) return cached;
    // A dedicated chapter body is preferable to its larger page wrapper.
    return bestRoot(document.querySelectorAll(CHAPTER_ROOTS))
      || bestRoot(document.querySelectorAll('article,main,[role="main"],.content'))
      || bestRoot(Array.from(document.querySelectorAll('div')).filter(el => el.querySelector('p,sentence,.sentence')));
  }
  function detectStory() {
    const current = new URL(location.href);
    const link = document.querySelector('a[rel="up"],.breadcrumb a[href*="/novel/"],.breadcrumb a[href*="/book/"],[aria-label="breadcrumb"] a[href*="/novel/"]');
    if (link) { try { const url = new URL(link.href); if (url.hostname === current.hostname) return WNT.storyFromURL(url.href); } catch {} }
    return WNT.storyFromURL(current.href);
  }
  function selectorFor(el) {
    const parts = [];
    while (el && el !== document.body) {
      if (el.id) { parts.unshift('#' + CSS.escape(el.id)); break; }
      const tag = el.tagName.toLowerCase(); let index = 1;
      for (let sibling = el.previousElementSibling; sibling; sibling = sibling.previousElementSibling) if (sibling.tagName === el.tagName) index++;
      parts.unshift(`${tag}:nth-of-type(${index})`); el = el.parentElement;
    }
    return parts.join(' > ') || 'body';
  }
  globalThis.WNTExtract = { paragraphs, findRoot, detectStory, selectorFor, visible };
})();
