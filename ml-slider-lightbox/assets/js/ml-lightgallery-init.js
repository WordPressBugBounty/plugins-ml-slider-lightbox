/**
 * MetaSlider Lightbox - Clean Implementation
 * Simple class-based lightbox functionality
 */

(function($) {
    'use strict';

    const CONSTANTS = {
        SELECTORS: {
            WP_GALLERY: '.wp-block-gallery',
            ML_LIGHTBOX_ENABLED: '.ml-lightbox-enabled',
            ML_LIGHTBOX_BUTTON: '.ml-lightbox-button',
            LG_INITIALIZED: '.lg-initialized',
            CONTENT_CONTAINERS: '.entry-content, .post-content, .page-content, article, .content, main, [role="main"], .site-main, .elementor-widget-theme-post-content, .et_pb_section, .fusion-body'
        },
        CLASSES: {
            ML_LIGHTBOX_ENABLED: 'ml-lightbox-enabled',
            ML_LIGHTBOX_BUTTON: 'ml-lightbox-button',
            LG_INITIALIZED: 'lg-initialized'
        },
        VIDEO_HANDLERS: {
            youtube: {
                selector: 'div.youtube[data-id]',
                idAttr: 'data-id',
                urlTemplate: (id) => `https://www.youtube.com/watch?v=${id}`,
                thumbTemplate: (id) => `https://img.youtube.com/vi/${id}/maxresdefault.jpg`
            },
            vimeo: {
                selector: 'div.vimeo[data-id]',
                idAttr: 'data-id',
                urlTemplate: (id, hash) => getVimeoWatchUrl(id, hash),
                thumbTemplate: (id) => `https://vumbnail.com/${id}.jpg`,
                fallbackSelectors: ['[data-slide-id]', 'a[href*="vimeo.com"]']
            },
            externalVideo: {
                selector: 'div.external-video',
                sourcesAttr: 'data-sources',
                posterAttr: 'data-poster'
            },
            localVideo: {
                selector: 'div.local-video',
                sourcesAttr: 'data-sources',
                posterAttr: 'data-poster'
            }
        }
    };

    var _metasliderButtonSliderId = null;

    function escapeHtml(str) {
        return $('<div>').text(str).html();
    }

    function isSafeCaptionUrl(url) {
        var value = $.trim(url || '');

        return value === '' ||
            value.charAt(0) === '#' ||
            value.charAt(0) === '/' ||
            /^(https?:|mailto:|tel:)/i.test(value);
    }

    // File extensions the "Link to Image File" override treats as an image.
    var IMAGE_HREF_EXTENSION = /\.(jpe?g|png|gif|webp)$/i;

    /**
     * Return the href as a normalised http(s) image URL, or '' if it is not one.
     *
     * @since 2.39.1
     * @param {string} href The anchor's raw href attribute.
     * @returns {string} A safe, normalised image URL, or '' when the href is not one.
     */
    function safeImageHref(href) {
        var raw = $.trim(href || '');
        if (!raw) {
            return '';
        }

        var parsed;
        try {
            parsed = new URL(raw, window.location.href);
        } catch (e) {
            return '';
        }

        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return '';
        }

        var path;
        try {
            path = decodeURIComponent(parsed.pathname);
        } catch (e) {
            path = parsed.pathname;
        }

        if (!IMAGE_HREF_EXTENSION.test(path)) {
            return '';
        }

        return parsed.href;
    }

    // Caption tags kept in the lightbox, with the attributes each may keep.
    var CAPTION_ALLOWED_TAGS = {
        a: ['href', 'title', 'target', 'rel'],
        b: [],
        br: [],
        em: [],
        i: [],
        p: [],
        span: [],
        strong: []
    };

    // Removed together with their content. 'template' must stay: its content
    // lives in a separate fragment that the walk below never visits.
    var CAPTION_DROPPED_TAGS = {
        script: true, style: true, template: true, noscript: true,
        iframe: true, object: true, embed: true, textarea: true, title: true
    };

    // Unwrapped tags that start a new line, so "<div>A</div><div>B</div>" reads "A<br>B".
    var CAPTION_BLOCK_TAGS = {
        address: true, article: true, aside: true, blockquote: true, dd: true, div: true,
        dl: true, dt: true, figcaption: true, figure: true, footer: true, h1: true,
        h2: true, h3: true, h4: true, h5: true, h6: true, header: true, hr: true,
        li: true, main: true, nav: true, ol: true, pre: true, section: true,
        table: true, td: true, th: true, tr: true, ul: true
    };

    var HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

    /**
     * Whether a caption node is visible content (text or an element other than <br>).
     *
     * @since 2.39.0
     */
    function isCaptionContent(node) {
        return node.nodeType === 1
            ? node.nodeName.toLowerCase() !== 'br'
            : node.nodeType === 3 && /\S/.test(node.nodeValue);
    }

    /**
     * The MetaSlider Downloads button keeps its class and its colour variables, nothing else.
     *
     * @since 2.40.0
     */
    function isDownloadButtonAttribute(name, value) {
        value = $.trim(String(value || ''));
        if ('class' === name) {
            return /^ml-dl-button$/.test(value);
        }
        if ('style' === name) {
            return /^--ml-dl-(bg|color|bg-hover|color-hover)\s*:\s*#[0-9a-f]{3,8}(\s*;\s*--ml-dl-(bg|color|bg-hover|color-hover)\s*:\s*#[0-9a-f]{3,8})*\s*;?$/i.test(value);
        }
        return false;
    }

    /**
     * Remove attributes a caption tag may not keep, and unsafe link targets.
     *
     * @since 2.39.0
     */
    function cleanCaptionAttributes(element, tag) {
        $.each($.makeArray(element.attributes), function(index, attribute) {
            var name = attribute.name.toLowerCase();

            if ('a' === tag && isDownloadButtonAttribute(name, attribute.value)) {
                return;
            }

            if (CAPTION_ALLOWED_TAGS[tag].indexOf(name) === -1 ||
                ('href' === name && !isSafeCaptionUrl(attribute.value))) {
                element.removeAttribute(attribute.name);
            }
        });

        if ('a' === tag && '_blank' === (element.getAttribute('target') || '').toLowerCase()) {
            element.setAttribute('rel', 'noopener noreferrer');
        }
    }

    /**
     * Sanitise the children of a caption node in place.
     *
     * @since 2.39.0
     */
    function sanitizeCaptionChildren(parent) {
        var lineHasContent = false;
        var breakPending = false;

        $.each($.makeArray(parent.childNodes), function(index, node) {
            var doc = parent.ownerDocument;
            var tag = node.nodeType === 1 ? node.nodeName.toLowerCase() : '';
            var isBlock = false;
            var nodes = [node];

            // Comments, foreign content (svg, math) and dropped tags go entirely.
            if ((node.nodeType !== 1 && node.nodeType !== 3) ||
                (tag && (node.namespaceURI !== HTML_NAMESPACE || CAPTION_DROPPED_TAGS[tag]))) {
                parent.removeChild(node);
                return;
            }

            if (tag) {
                sanitizeCaptionChildren(node);

                if (Object.prototype.hasOwnProperty.call(CAPTION_ALLOWED_TAGS, tag)) {
                    cleanCaptionAttributes(node, tag);
                } else {
                    isBlock = !!CAPTION_BLOCK_TAGS[tag];
                    nodes = $.makeArray(node.childNodes);
                    if (isBlock && lineHasContent) {
                        parent.insertBefore(doc.createElement('br'), node);
                        lineHasContent = false;
                    }
                    $.each(nodes, function(i, child) {
                        parent.insertBefore(child, node);
                    });
                    parent.removeChild(node);
                }
            }

            if ('br' === tag) {
                lineHasContent = false;
                breakPending = false;
                return;
            }

            $.each(nodes, function(i, child) {
                if (child.nodeName.toLowerCase() === 'br') {
                    lineHasContent = false;
                    breakPending = false;
                } else if (isCaptionContent(child)) {
                    if (breakPending) {
                        parent.insertBefore(doc.createElement('br'), child);
                        breakPending = false;
                    }
                    lineHasContent = true;
                }
            });

            if (isBlock) {
                breakPending = lineHasContent;
                lineHasContent = false;
            }
        });
    }

    function sanitizeCaptionHtml(html) {
        // Parse in a detached document so nothing loads or runs (e.g. <img onerror>).
        var root = document.implementation.createHTMLDocument('').createElement('div');

        root.innerHTML = html || '';
        sanitizeCaptionChildren(root);

        return $.trim(root.innerHTML);
    }

    function getButtonText(sliderId) {
        var id = sliderId !== undefined ? sliderId : _metasliderButtonSliderId;
        if (resolveSliderIcon(id)) {
            return '<svg class="ml-lightbox-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M21 9V3H15M21 3L13 11M10 5H7.8C6.11984 5 5.27976 5 4.63803 5.32698C4.07354 5.6146 3.6146 6.07354 3.32698 6.63803C3 7.27976 3 8.11984 3 9.8V16.2C3 17.8802 3 18.7202 3.32698 19.362C3.6146 19.9265 4.07354 20.3854 4.63803 20.673C5.27976 21 6.11984 21 7.8 21H14.2C15.8802 21 16.7202 21 17.362 20.673C17.9265 20.3854 18.3854 19.9265 18.673 19.362C19 18.7202 19 17.8802 19 16.2V14" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        }

        return (typeof mlLightboxSettings !== 'undefined' && mlLightboxSettings.button_text)
               ? mlLightboxSettings.button_text
               : 'Open in Gallery';
    }

    /**
     * Add accessibility attributes to overlay elements
     * @param {jQuery} $overlay - The overlay element
     * @param {string} type - Type of content ('image' or 'video')
     * @param {string} altText - Alt text or description
     */
    function addOverlayAccessibility($overlay, type, altText) {
        altText = altText || type;
        $overlay.attr({
            'role': 'button',
            'aria-label': 'View ' + type + (altText ? ' - ' + altText : ''),
            'tabindex': '0'
        });

        $overlay.on('keydown', function(e) {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                $(this).click();
            }
        });
    }

    /**
     * Add accessible name (aria-label) to a link based on image alt text
     * @param {jQuery} $link - The link element
     * @param {jQuery} $img - The image element inside the link
     */
    function addAccessibleNameToLink($link, $img) {
        if (!$link || !$img || $img.length === 0) return;

        var altText = $img.attr('alt') || '';
        var ariaLabel = 'View image' + (altText ? ': ' + altText : '');

        if (!$link.attr('aria-label') && !$link.text().trim()) {
            $link.attr('aria-label', ariaLabel);
        }
    }

    function isInsideMetaSliderContainer($element) {
        var $container = $element.closest('.metaslider, [id*="metaslider"], .filmstrip, [id*="filmstrip"]');
        if ($container.length > 0) {
            if ($container.is('body') || $container.is('html')) {
                return false;
            }
        }
        return $container.length > 0;
    }

    $(document).ready(function() {
        if ($('#ml-lightbox-sr-live').length === 0) {
            $('<div id="ml-lightbox-sr-live" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></div>')
                .appendTo('body');
        }

        // Must run before any lightGallery() call so every instance is enhanced.
        // lightGallery's events are non-bubbling CustomEvents, so the a11y wiring
        // binds per instance rather than on document.
        installLightGalleryA11y();

        initLightboxes();
        removeConflictingAttributes();
        ensureAccessibleNames();
    });

    /**
     * Translated screen-reader string, with an English fallback.
     */
    function mlA11yString(key, fallback) {
        var strings = (typeof mlLightboxSettings !== 'undefined' && mlLightboxSettings.a11y_strings) || {};
        return strings[key] || fallback;
    }

    function mlFormat(template, a, b) {
        return String(template).replace('%1$d', a).replace('%2$d', b).replace('%d', a);
    }

    var ML_FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
        'textarea:not([disabled]), iframe, video[controls], [tabindex]:not([tabindex="-1"])';

    function mlVisibleFocusables(root) {
        return Array.prototype.filter.call(root.querySelectorAll(ML_FOCUSABLE), function(node) {
            if (node.disabled || node.hidden) { return false; }
            var cs = window.getComputedStyle(node);
            if (cs.display === 'none' || cs.visibility === 'hidden') { return false; }
            return node.getClientRects().length > 0;
        });
    }

    function mlPlainText(html) {
        if (!html || typeof html !== 'string') { return ''; }
        // lightGallery also accepts a selector as subHtml; that is not caption text.
        if (html.charAt(0) === '.' || html.charAt(0) === '#') { return ''; }
        return $.trim($('<div>').html(html).text());
    }

    /**
     * Wrap the global lightGallery() factory so every instance, from any init
     * path (galleries, WordPress images, MetaSlider, Pro), gets the same
     * accessibility layer. The vendor library itself is left untouched.
     */
    function installLightGalleryA11y() {
        if (typeof window.lightGallery !== 'function' || window.lightGallery._mlA11y) {
            return;
        }
        var original = window.lightGallery;
        var wrapped = function(el) {
            var instance = original.apply(this, arguments);
            try {
                enhanceLightGalleryA11y(el, instance);
            } catch (e) {
                // Never let the a11y layer break the gallery itself.
            }
            return instance;
        };
        Object.keys(original).forEach(function(key) { wrapped[key] = original[key]; });
        wrapped._mlA11y = true;
        window.lightGallery = wrapped;
    }

    /**
     * Dialog name and semantics, focus return, a complete focus trap, keyboard
     * thumbnails, slide announcements and alt text for one lightGallery instance.
     * WCAG 1.1.1, 1.3.1, 2.1.1, 2.4.3, 4.1.2, 4.1.3.
     */
    function enhanceLightGalleryA11y(el, instance) {
        if (!el || !instance || !instance.$container || el._mlA11yInstance === instance) { return; }
        var container = instance.$container.get();
        var outer     = instance.outer ? instance.outer.get() : null;
        if (!container || !outer) { return; }

        // A gallery can be destroyed and rebuilt on the same element (WooCommerce
        // does this). Drop the previous instance's listeners and bind to the new one.
        if (typeof el._mlA11yCleanup === 'function') { el._mlA11yCleanup(); }
        el._mlA11yInstance = instance;
        var bound = [];
        var on = function(type, fn, capture) {
            el.addEventListener(type, fn, capture);
            bound.push([type, fn, capture]);
        };
        el._mlA11yCleanup = function() {
            bound.forEach(function(b) { el.removeEventListener(b[0], b[1], b[2]); });
            bound = [];
            el._mlA11yInstance = null;
        };

        var settings = instance.settings || {};
        var isInline = !!(settings.container && settings.container !== document.body);
        var opener   = null;
        var clicked  = null;

        // An inline carousel sits in the page, so it is a labelled region, not a modal.
        // aria-modal there would hide the rest of the page from screen readers.
        if (isInline) {
            container.removeAttribute('aria-modal');
            container.setAttribute('role', 'region');
            container.setAttribute('aria-roledescription', 'carousel');
            if (!container.hasAttribute('aria-labelledby')) {
                container.setAttribute('aria-label', mlA11yString('carouselLabel', 'Gallery'));
            }
        } else if (!container.hasAttribute('aria-labelledby') && !container.hasAttribute('aria-label')) {
            container.setAttribute('aria-label', mlA11yString('dialogLabel', 'Image gallery'));
        }

        // One combined announcement replaces lightGallery's own counter and caption
        // live regions, which fire separately and, inline, on every autoplay tick.
        var status = document.createElement('div');
        status.className = 'ml-sr-only';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        status.setAttribute('aria-atomic', 'true');
        outer.appendChild(status);

        var quietNativeLiveRegions = function() {
            Array.prototype.forEach.call(outer.querySelectorAll('.lg-counter, .lg-sub-html'), function(node) {
                node.removeAttribute('role');
                node.setAttribute('aria-live', 'off');
            });
        };

        var announce = function(index) {
            if (isInline && !container.contains(document.activeElement)) { return; }
            var items = instance.galleryItems || [];
            var item  = items[index] || {};
            var parts = [];
            if (items.length > 1) {
                parts.push(mlFormat(mlA11yString('slideOf', 'Slide %1$d of %2$d'), index + 1, items.length));
            }
            if (item.alt) { parts.push(item.alt); }
            var caption = mlPlainText(item.subHtml);
            if (caption && caption !== item.alt) { parts.push(caption); }
            status.textContent = '';
            setTimeout(function() { status.textContent = parts.join('. '); }, 100);
        };

        // lightGallery writes no alt at all when the source had none.
        var fixSlideAlt = function(index) {
            var slide = document.getElementById('lg-item-' + instance.lgId + '-' + index);
            if (!slide) { return; }
            var alt = ((instance.galleryItems || [])[index] || {}).alt || '';
            Array.prototype.forEach.call(slide.querySelectorAll('img:not([alt])'), function(img) {
                img.setAttribute('alt', alt);
            });
            Array.prototype.forEach.call(slide.querySelectorAll('iframe:not([title])'), function(frame) {
                frame.setAttribute('title', alt || mlA11yString('video', 'Video'));
            });
        };

        // lg-thumbnail renders plain <div>s: not focusable, no name, no state.
        var patchThumbs = function() {
            var items = instance.galleryItems || [];
            Array.prototype.forEach.call(outer.querySelectorAll('.lg-thumb-item'), function(thumb) {
                var idx = parseInt(thumb.getAttribute('data-lg-item-id'), 10);
                if (isNaN(idx)) { return; }
                if (!thumb._mlA11y) {
                    thumb._mlA11y = true;
                    thumb.setAttribute('role', 'button');
                    thumb.setAttribute('tabindex', '0');
                    thumb.addEventListener('keydown', function(e) {
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            // lg-thumbnail ignores synthetic clicks until a real mouse
                            // or touch release, so go to the slide directly.
                            if (!instance.lgBusy && idx !== instance.index) {
                                instance.slide(idx, false, true, false);
                            }
                        }
                    });
                }
                var label = mlFormat(mlA11yString('goToSlide', 'Go to slide %d'), idx + 1);
                if (items[idx] && items[idx].alt) { label += ': ' + items[idx].alt; }
                thumb.setAttribute('aria-label', label);
                var img = thumb.querySelector('img');
                if (img) { img.setAttribute('alt', ''); }
                if (idx === instance.index) {
                    thumb.setAttribute('aria-current', 'true');
                } else {
                    thumb.removeAttribute('aria-current');
                }
            });
        };

        // Safari does not focus a clicked link, so remember what was clicked too.
        on('click', function(e) {
            clicked = e.target && e.target.closest ? e.target.closest('a, button, [tabindex]') : null;
        }, true);

        on('lgBeforeOpen', function() {
            var active = document.activeElement;
            opener = (active && active !== document.body && !container.contains(active)) ? active : clicked;
        });

        on('lgAfterOpen', function() {
            quietNativeLiveRegions();
            patchThumbs();
            fixSlideAlt(instance.index);
            if (!isInline && !container.contains(document.activeElement)) {
                container.focus({ preventScroll: true });
            }
            announce(instance.index);
        });

        on('lgUpdateSlides', patchThumbs);
        on('lgAfterAppendSubHtml', quietNativeLiveRegions);
        on('lgSlideItemLoad', function(e) { fixSlideAlt(e.detail ? e.detail.index : instance.index); });

        on('lgAfterSlide', function(e) {
            var index = e.detail ? e.detail.index : instance.index;
            quietNativeLiveRegions();
            patchThumbs();
            fixSlideAlt(index);
            announce(index);
        });

        on('lgAfterClose', function() {
            var target = opener;
            opener  = null;
            clicked = null;
            if (isInline || !target || !target.isConnected || typeof target.focus !== 'function') { return; }
            target.focus({ preventScroll: true });
        });

        if (isInline) { return; }

        // lightGallery's own trap only cycles a[href]/button/input, so it skips the
        // thumbnails and the jump-to-slide counter. Handle Tab here and stop the
        // event before it reaches lightGallery's window listener.
        container.addEventListener('keydown', function(e) {
            if (!instance.lgOpened) { return; }

            if (e.key === 'Escape' && !settings.keyPress && settings.closable !== false) {
                // Keyboard shortcuts off in the gallery settings must not also remove Escape.
                e.preventDefault();
                instance.closeGallery();
                return;
            }

            if (e.key !== 'Tab') { return; }
            var focusables = mlVisibleFocusables(container);
            e.stopPropagation();
            if (!focusables.length) {
                e.preventDefault();
                return;
            }
            var first  = focusables[0];
            var last   = focusables[focusables.length - 1];
            var active = document.activeElement;
            if (e.shiftKey && (active === first || active === container || !container.contains(active))) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && (active === last || !container.contains(active))) {
                e.preventDefault();
                first.focus();
            }
        });
    }

    /**
     * Announce message to screen readers via live region
     * @param {string} message - The message to announce
     */
    function announceToScreenReader(message) {
        var $liveRegion = $('#ml-lightbox-sr-live');
        if ($liveRegion.length > 0) {
            $liveRegion.text(message);
            setTimeout(function() {
                $liveRegion.text('');
            }, 1000);
        }
    }

    /**
     * Remove conflicting attributes when lightbox button is present
     * Prevents container clicks when buttons are available
     */
    function removeConflictingAttributes() {
        $('.ml-lightbox-enabled').each(function() {
            var $container = $(this);

            if ($container.find('.ml-lightbox-button').length > 0) {
                $container.removeAttr('href');
                $container.removeAttr('data-src');
                $container.removeAttr('data-thumb');
            }
        });
    }

    /**
     * Ensure all lightbox-enabled links have accessible names
     * Adds aria-label to links without accessible text
     */
    function ensureAccessibleNames() {
        $('.ml-lightbox-enabled').each(function() {
            var $link = $(this);

            if ($link.attr('aria-label') || $link.text().trim()) {
                return;
            }

            var $img = $link.find('img').first();
            if ($img.length > 0) {
                ensureImageAltAttribute($img);
                addAccessibleNameToLink($link, $img);
            }
        });

        $('a[data-src]').each(function() {
            var $link = $(this);

            if ($link.attr('aria-label') || $link.text().trim()) {
                return;
            }

            var $img = $link.find('img').first();
            if ($img.length > 0) {
                ensureImageAltAttribute($img);
                addAccessibleNameToLink($link, $img);
            }
        });
    }

    /**
     * Ensure an image has an alt attribute
     * @param {jQuery} $img - The image element
     */
    function ensureImageAltAttribute($img) {
        if (typeof $img.attr('alt') === 'undefined') {
            var src = getImageSrc($img) || '';
            var filename = src.split('/').pop().split('?')[0];
            var altText = '';

            if (filename) {
                altText = filename
                    .replace(/\.(jpg|jpeg|png|gif|webp|svg)$/i, '')
                    .replace(/[-_]/g, ' ')
                    .trim();
            }

            $img.attr('alt', altText);
        }
    }

    /**
     * Main initialization function
     */
    function initLightboxes() {

        if (typeof lightGallery === 'undefined') {
            console.warn('MetaSlider Lightbox: LightGallery not loaded');
            return;
        }

        if (typeof mlLightboxSettings === 'undefined') {
            console.warn('MetaSlider Lightbox: Settings not available');
            return;
        }

        initLightboxSystems();

    }

    function initLightboxSystems() {
        initMetaSlider();

        var manualExcluded = mlLightboxSettings.manual_excluded === true || mlLightboxSettings.manual_excluded === '1' || mlLightboxSettings.manual_excluded === 1;

        if (!manualExcluded) {
            var $elements = $('.ml-lightbox-enabled');
            var useButtonsForManual = false;
            if (typeof mlLightboxSettings !== 'undefined' && mlLightboxSettings.metaslider_options) {
                useButtonsForManual = mlLightboxSettings.metaslider_options.show_lightbox_button !== false;
            }

            $elements.each(function() {
                var $element = $(this);
                if (isInsideMetaSliderContainer($element)) {
                    return;
                }
                initLightboxEnabled($element, useButtonsForManual);
            });
        }

        var overrideEnabled = typeof mlLightboxSettings !== 'undefined' && (mlLightboxSettings.override_enlarge_on_click === true || mlLightboxSettings.override_enlarge_on_click === '1' || mlLightboxSettings.override_enlarge_on_click === 1);
        if (overrideEnabled && !manualExcluded) {
            var $wordpressOverrideGalleries = $('.wp-block-gallery').filter(function() {
                var $gallery = $(this);
                var $wpImagesOld = $gallery.find('.wp-lightbox-container img[data-wp-on], .wp-lightbox-container img[data-wp-interactive]');
                var $wpContainersNew = $gallery.find('.wp-lightbox-container[data-wp-interactive="core/image"]');
                return ($wpImagesOld.length > 1 || $wpContainersNew.length > 1) &&
                       !$gallery.hasClass('ml-lightbox-enabled') &&
                       !$gallery.hasClass('lg-initialized');
            });

            $wordpressOverrideGalleries.each(function() {
                initWordPressGallery($(this), useButtonsForManual);
            });
        }

        var pageExcluded = mlLightboxSettings.page_excluded === true || mlLightboxSettings.page_excluded === '1' || mlLightboxSettings.page_excluded === 1;
        if (typeof mlLightboxSettings !== 'undefined' && mlLightboxSettings.enable_galleries && !pageExcluded) {
            var $wordpressGalleries = $('.wp-block-gallery').filter(function() {
                var $gallery = $(this);

                if ($gallery.attr('data-ml-exclude-gallery') === 'true') {
                    return false;
                }
                var $wpImagesOld = $gallery.find('.wp-lightbox-container img[data-wp-on], .wp-lightbox-container img[data-wp-interactive]');
                var $wpContainersNew = $gallery.find('.wp-lightbox-container[data-wp-interactive="core/image"]');
                var overrideEnabled = mlLightboxSettings.override_enlarge_on_click === true || mlLightboxSettings.override_enlarge_on_click === '1' || mlLightboxSettings.override_enlarge_on_click === 1;
                if (!overrideEnabled && ($wpImagesOld.length > 0 || $wpContainersNew.length > 0)) {
                    return false;
                }
                return ($wpImagesOld.length > 1 || $wpContainersNew.length > 1) &&
                       !$gallery.hasClass('ml-lightbox-enabled') &&
                       !$gallery.hasClass('lg-initialized');
            });

            $wordpressGalleries.each(function() {
                initWordPressGallery($(this), useButtonsForManual);
            });

            var $classicGalleries = $('.gallery').filter(function() {
                var $gallery = $(this);

                if ($gallery.attr('data-ml-exclude-gallery') === 'true') {
                    return false;
                }

                var $galleryLinks = $gallery.find('a.ml-gallery-lightbox');

                return $galleryLinks.length > 1 &&
                       !$gallery.hasClass('ml-lightbox-enabled') &&
                       !$gallery.hasClass('lg-initialized');
            });

            $classicGalleries.each(function() {
                initClassicGallery($(this));
            });
        }

        if (!manualExcluded) {
            var $wordpressContainersOld = $('.wp-lightbox-container').has('button[data-wp-on], button.lightbox-trigger');
            var $wordpressContainersNew = $('.wp-lightbox-container[data-wp-interactive="core/image"]');
            var $allWordpressContainers = $wordpressContainersOld.add($wordpressContainersNew);

            var $unprocessedContainers = $allWordpressContainers.filter(function() {
                var $figure = $(this);
                var $parentGallery = $figure.closest('.wp-block-gallery');

                var overrideEnabled = typeof mlLightboxSettings !== 'undefined' && (mlLightboxSettings.override_enlarge_on_click === true || mlLightboxSettings.override_enlarge_on_click === '1' || mlLightboxSettings.override_enlarge_on_click === 1);
                if (!overrideEnabled) {
                    return false;
                }

            if ($parentGallery.length > 0) {
                var $galleryContainers = $parentGallery.find('.wp-lightbox-container[data-wp-interactive="core/image"], .wp-lightbox-container').has('button[data-wp-on], button.lightbox-trigger');
                if ($galleryContainers.length > 1) {
                    return false;
                }
            }

            return !$figure.hasClass('ml-lightbox-enabled') &&
                   !$figure.find('.ml-lightbox-enabled').length &&
                   !$figure.hasClass('lg-initialized') &&
                   ($parentGallery.length === 0 || !$parentGallery.hasClass('lg-initialized'));
        });

            $unprocessedContainers.each(function() {
                var $container = $(this);
                var $img = $container.find('img').first();

                if ($img.length) {
                    if (useButtonsForManual) {
                        initWordPressEnlargeOnClickWithButton($img);
                    } else {
                        initWordPressEnlargeOnClick($img);
                    }
                }
            });
        }

        var overrideEnabled = typeof mlLightboxSettings !== 'undefined' &&
            (mlLightboxSettings.override_enlarge_on_click === true ||
             mlLightboxSettings.override_enlarge_on_click === '1' ||
             mlLightboxSettings.override_enlarge_on_click === 1);

        if (overrideEnabled && !manualExcluded) {
            var $enlargeOnClickGalleries = $('.wp-block-gallery').filter(function() {
                var $gallery = $(this);
                var $wpButtons = $gallery.find('button[data-wp-on], button.lightbox-trigger');

                return $wpButtons.length > 1 &&
                       !$gallery.hasClass('ml-lightbox-enabled') &&
                       !$gallery.hasClass('lg-initialized');
            });

            $enlargeOnClickGalleries.each(function() {
                initEnlargeOnClickGallery($(this), useButtonsForManual);
            });
        }

        var linkOverrideEnabled = typeof mlLightboxSettings !== 'undefined' &&
            (mlLightboxSettings.override_link_to_image_file === true ||
             mlLightboxSettings.override_link_to_image_file === '1' ||
             mlLightboxSettings.override_link_to_image_file === 1);

        if (linkOverrideEnabled && !manualExcluded) {
            var $linkToMediaManualGalleries = $('.wp-block-gallery').filter(function() {
                var $gallery = $(this);
                var $mediaLinks = $gallery.find('a[href*=".jpg"], a[href*=".jpeg"], a[href*=".png"], a[href*=".gif"], a[href*=".webp"]').filter(function() {
                    return $(this).find('img').length > 0;
                });

                return $mediaLinks.length > 1 &&
                       !$gallery.hasClass('ml-lightbox-enabled') &&
                       !$gallery.hasClass('lg-initialized') &&
                       $gallery.find('.wp-lightbox-container').length === 0 &&
                       $gallery.find('button[data-wp-on], button.lightbox-trigger').length === 0;
            });

            $linkToMediaManualGalleries.each(function() {
                initLinkToMediaManualGallery($(this), useButtonsForManual);
            });
        }

        if (typeof mlLightboxSettings !== 'undefined' && mlLightboxSettings.enable_galleries && !pageExcluded) {
            var $linkToMediaGalleries = $('.wp-block-gallery').filter(function() {
                var $gallery = $(this);

                if ($gallery.attr('data-ml-exclude-gallery') === 'true') {
                    return false;
                }

                var $mediaLinks = $gallery.find('a[href*=".jpg"], a[href*=".jpeg"], a[href*=".png"], a[href*=".gif"], a[href*=".webp"]').filter(function() {
                    return $(this).find('img').length > 0;
                });

                return $mediaLinks.length > 1 &&
                       !$gallery.hasClass('ml-lightbox-enabled') &&
                       !$gallery.hasClass('lg-initialized') &&
                       $gallery.find('.wp-lightbox-container').length === 0;
            });

            $linkToMediaGalleries.each(function() {
                initLinkToMediaGallery($(this), useButtonsForManual);
            });
        }

        if (typeof mlLightboxSettings !== 'undefined' && mlLightboxSettings.enable_galleries && !pageExcluded) {
            var $plainImageGalleries = $('.wp-block-gallery').filter(function() {
                var $gallery = $(this);

                if ($gallery.attr('data-ml-exclude-gallery') === 'true') {
                    return false;
                }

                var $images = $gallery.find('img');
                var $mediaLinks = $gallery.find('a[href*=".jpg"], a[href*=".jpeg"], a[href*=".png"], a[href*=".gif"], a[href*=".webp"]');
                var $wpLightboxImages = $gallery.find('img[data-wp-on], img[data-wp-interactive]');

                return $images.length > 1 &&
                       $mediaLinks.length === 0 &&
                       $wpLightboxImages.length === 0 &&
                       !$gallery.hasClass('ml-lightbox-enabled') &&
                       !$gallery.hasClass('lg-initialized');
            });

            $plainImageGalleries.each(function() {
                initPlainImageGallery($(this), useButtonsForManual);
            });
        }

        if (mlLightboxSettings.override_link_to_image_file && !manualExcluded) {
            var $mediaLinks = $('a[href*=".jpg"], a[href*=".jpeg"], a[href*=".png"], a[href*=".gif"], a[href*=".webp"]').filter(function() {
                var $link = $(this);
                var $parentGallery = $link.closest('.wp-block-gallery');
                var $parentContainer = $link.closest('.wp-lightbox-container');
                var $wooGallery = $link.closest('.woocommerce-product-gallery');
                var $mlGallery = $link.closest('.ml-gallery-container');
                // Skip links in comments: visitor-supplied markup (#916).
                var $comments = $link.closest('#comments, .comments-area, .comment-list, .comment-content, .comment-body, .wp-block-comments, .wp-block-comment-template, .wp-block-post-comments');
                // Each selector is tested on its own, so an invalid one skips only itself.
                var excluded = (mlLightboxSettings.exclude_css_selectors || []).some(function(selector) {
                    try { return $link.is(selector); } catch (e) { return false; }
                });
                return $link.find('img').length > 0 &&
                       !excluded &&
                       $comments.length === 0 &&
                       safeImageHref($link.attr('href')) !== '' &&
                       $parentGallery.length === 0 &&
                       $parentContainer.length === 0 &&
                       $wooGallery.length === 0 &&
                       $mlGallery.length === 0 &&
                       // Skip links inside any container that already runs its own
                       // lightGallery (a classic [gallery], a data-lg container...), so
                       // one click never opens two lightboxes. closest() includes the link.
                       !$link.closest('.lg-initialized').length &&
                       !$link.closest('.ml-lightbox-enabled').length;
            });

            $mediaLinks.each(function() {
                if (useButtonsForManual) {
                    initLinkToMediaFileWithButton($(this));
                } else {
                    initLinkToMediaFile($(this));
                }
            });
        }

        if (mlLightboxSettings.enable_on_content && !pageExcluded) {
            var contentImageSelectors = [];
            var containers = CONSTANTS.SELECTORS.CONTENT_CONTAINERS.split(', ');
            containers.forEach(function(container) {
                contentImageSelectors.push(container + ' img[src$=".jpg"]');
                contentImageSelectors.push(container + ' img[src$=".jpeg"]');
                contentImageSelectors.push(container + ' img[src$=".png"]');
                contentImageSelectors.push(container + ' img[src$=".gif"]');
                contentImageSelectors.push(container + ' img[src$=".webp"]');
                contentImageSelectors.push(container + ' img[src$=".svg"]');
            });

            var $standaloneImages = $(contentImageSelectors.join(', ')).filter(function() {
                var $img = $(this);
                if ($img.closest('.wp-block-gallery').length > 0) {
                    return false;
                }
                if ($img.closest('.woocommerce-product-gallery').length > 0) {
                    return false;
                }
                if (isInsideMetaSliderContainer($img)) {
                    return false;
                }
                if ($img.closest('.flex-control-nav, .flex-control-thumbs, .filmstrip').length > 0) {
                    return false;
                }
                if ($img.hasClass('ml-lightbox-enabled') ||
                    $img.closest('.ml-lightbox-wrapper').length > 0 ||
                    $img.closest('.ml-image-overlay').length > 0 ||
                    $img.siblings('.ml-lightbox-button').length > 0 ||
                    $img.parent().hasClass('lg-initialized')) {
                    return false;
                }
                if ($img.parent('a').length > 0) {
                    return false;
                }
                if ($img.hasClass('wp-post-image')) {
                    return false;
                }
                if ($img.attr('data-wp-on') || $img.attr('data-wp-interactive')) {
                    return false;
                }
                if ($img.attr('data-ml-exclude') === 'true') {
                    return false;
                }

                var uiClasses = ['custom-logo', 'site-logo', 'logo', 'avatar', 'icon', 'emoji', 'thumbnail', 'thumb'];
                for (var i = 0; i < uiClasses.length; i++) {
                    if ($img.hasClass(uiClasses[i])) {
                        return false;
                    }
                }

                var uiContainers = ['.wp-block-site-logo', '.site-logo', '.site-branding', '.site-header', '.site-footer', '.navigation', '.nav', '.menu', '.widget', '.sidebar'];
                for (var j = 0; j < uiContainers.length; j++) {
                    if ($img.closest(uiContainers[j]).length > 0) {
                        return false;
                    }
                }

                // 0 means no minimum, so only fall back to 200 when the setting is missing
                var minWidth = parseInt(mlLightboxSettings.minimum_image_width, 10);
                if (isNaN(minWidth)) {
                    minWidth = 200;
                }
                var minHeight = parseInt(mlLightboxSettings.minimum_image_height, 10);
                if (isNaN(minHeight)) {
                    minHeight = 200;
                }

                // Check displayed dimensions (not actual file size) to match server-side behavior
                var imgWidth = $img.width() || $img.attr('width') || 0;
                var imgHeight = $img.height() || $img.attr('height') || 0;

                if (minWidth > 0 && imgWidth > 0 && imgWidth < minWidth) {
                    return false;
                }
                if (minHeight > 0 && imgHeight > 0 && imgHeight < minHeight) {
                    return false;
                }

                return true;
            });

            $standaloneImages.each(function() {
                if (useButtonsForManual) {
                    handleSingleElementWithButton($(this));
                } else {
                    handleSingleElement($(this));
                }
            });
        }

        if (mlLightboxSettings.enable_featured_images && !pageExcluded) {
            $('a.ml-featured-lightbox[data-src]').filter(function() {
                return !$(this).hasClass('lg-initialized');
            }).each(function() {
                if (useButtonsForManual) {
                    initFeaturedImageWithButton($(this));
                } else {
                    initFeaturedImage($(this));
                }
            });
        }

        // Note: pageExcluded does NOT gate gallery init — galleries are explicitly
        // placed by the user and are unaffected by Automatic Mode content filtering.
        {
            /**
             * Apply all per-gallery data-lg-* settings onto a settings object.
             * Used by both regular and carousel init paths.
             */
            // Wrap caption HTML in a .ml-caption-text span so the caption
            // transition animates the text, not the .lg-sub-html bar. Set in JS
            // (never in the PHP data-sub-html attribute — wptexturize mangles
            // markup inside attributes). Idempotent.
            function wrapMlCaptionText(sub) {
                sub = sanitizeCaptionHtml(sub);
                if (sub && sub.indexOf('ml-caption-text') === -1) {
                    return '<span class="ml-caption-text">' + sub + '</span>';
                }
                return sub;
            }

            function bindLividSlides(container) {
                var autoplayFirst = container.getAttribute('data-lg-video-autoplay') === '1';
                var autoplayEach  = container.getAttribute('data-lg-video-autoplay-each') === '1';
                var openedAt      = -1;

                var frameAt = function(index) {
                    var inst  = container._mlLgInstance;
                    var item  = inst ? document.getElementById('lg-item-' + inst.lgId + '-' + index) : null;
                    var frame = item ? item.querySelector('iframe.lg-object') : null;
                    var src   = frame ? (frame.getAttribute('data-ml-livid-src') || frame.getAttribute('src') || '') : '';
                    return src.indexOf('https://livid.com/embed/') === 0 ? frame : null;
                };

                var load = function(index, autoplay, force) {
                    var frame = frameAt(index);
                    if (!frame) { return; }
                    var base   = frame.getAttribute('data-ml-livid-src');
                    if (!base) { return; }
                    var target = autoplay ? base + (base.indexOf('?') === -1 ? '?' : '&') + 'autoplay=1' : base;
                    if (force || frame.getAttribute('src') !== target) {
                        frame.setAttribute('src', target);
                    }
                };

                container.addEventListener('lgBeforeOpen', function() {
                    openedAt = container._mlLgInstance ? container._mlLgInstance.index : -1;
                });

                container.addEventListener('lgAfterAppendSlide', function(e) {
                    var frame = frameAt(e.detail.index);
                    if (!frame || frame.hasAttribute('data-ml-livid-src')) { return; }
                    frame.setAttribute('data-ml-livid-src', frame.getAttribute('src'));
                    frame.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture; encrypted-media');
                    var isCurrent = container._mlLgInstance.index === e.detail.index;
                    var isOpening = autoplayFirst && openedAt === e.detail.index;
                    if (isOpening) { openedAt = -1; }
                    load(e.detail.index, isCurrent && (autoplayEach || isOpening), true);
                });

                container.addEventListener('lgBeforeSlide', function(e) {
                    if (e.detail.prevIndex !== e.detail.index) {
                        load(e.detail.prevIndex, false, true);
                    }
                });

                container.addEventListener('lgAfterSlide', function(e) {
                    if (autoplayEach && e.detail.prevIndex !== e.detail.index) {
                        load(e.detail.index, true, false);
                    }
                });
            }

            function bindToolbarExtras(el, instance, $container) {
                var outer = instance && instance.outer ? instance.outer.get() : null;
                if (!outer) { return; }
                var strings = mlLightboxSettings.toolbar_strings || {};

                if ($container.attr('data-lg-back-to-start') === '1') {
                    var $start = $('<button type="button" class="lg-icon ml-lg-back-to-start"></button>')
                        .attr('aria-label', strings.backToStart || 'Back to start')
                        .attr('title', strings.backToStart || 'Back to start')
                        .html('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 5v14"/><path d="m18 17-5-5 5-5"/></svg>')
                        .on('click', function() {
                            if (instance.index !== 0) { instance.slide(0); }
                        });
                    $(outer).find('.lg-toolbar').first().append($start);

                    var syncStart = function(index) { $start.prop('disabled', index === 0); };
                    syncStart(instance.index || 0);
                    el.addEventListener('lgBeforeSlide', function(e) { syncStart(e.detail.index); });
                    el.addEventListener('lgAfterOpen', function() { syncStart(instance.index); });
                }

                if ($container.attr('data-lg-counter') === '1' && $container.attr('data-lg-jump-to-slide') === '1') {
                    var $current = $(outer).find('.lg-counter-current').first();
                    var jumpLabel = strings.jumpToSlide || 'Jump to slide';

                    var openJump = function() {
                        if ($current.prop('hidden')) { return; }
                        var total = instance.galleryItems.length;
                        var done  = false;
                        var $input = $('<input type="number" class="ml-lg-jump-input" inputmode="numeric">')
                            .attr({ min: 1, max: total, 'aria-label': jumpLabel })
                            .val(instance.index + 1);

                        var closeJump = function(go, refocus) {
                            if (done) { return; }
                            done = true;
                            var n = parseInt($input.val(), 10);
                            $input.remove();
                            $current.prop('hidden', false);
                            if (go && !isNaN(n) && instance.lgOpened) {
                                n = Math.min(total, Math.max(1, n)) - 1;
                                if (n !== instance.index) { instance.slide(n); }
                            }
                            if (refocus) { $current.trigger('focus'); }
                        };

                        $input.on('keydown', function(e) {
                            e.stopPropagation();
                            if (e.key === 'Enter') {
                                e.preventDefault();
                                closeJump(true, true);
                            } else if (e.key === 'Escape') {
                                e.preventDefault();
                                closeJump(false, true);
                            }
                        }).on('blur', function() {
                            closeJump(true, false);
                        });

                        $current.prop('hidden', true).after($input);
                        $input.trigger('focus').trigger('select');
                    };

                    $current
                        .addClass('ml-lg-jump')
                        .attr({ role: 'button', tabindex: '0', title: jumpLabel, 'aria-label': jumpLabel })
                        .on('click', openJump)
                        .on('keydown', function(e) {
                            if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                openJump();
                            }
                        });
                }
            }

            function applyGallerySettings(settings, $container) {
                var lgClass = $container.data('lg-class') || '';
                if (lgClass) { settings.addClass = lgClass; }

                var captionTransition = $container.data('lg-caption-transition');
                if (captionTransition && captionTransition !== 'none') {
                    settings.appendSubHtmlTo = '.lg-item';
                    settings.slideDelay = settings.slideDelay || 400;
                    settings.addClass = (settings.addClass ? settings.addClass + ' ' : '') + 'ml-cap-' + captionTransition;
                }

                settings.mode     = $container.data('lg-mode') || settings.mode;
                settings.controls = !!parseInt($container.data('lg-controls'), 10);
                settings.counter  = !!parseInt($container.data('lg-counter'), 10);
                settings.download = !!parseInt($container.data('lg-download'), 10);
                settings.loop     = !!parseInt($container.data('lg-loop'), 10);

                // Caption Content is the only source; never the image's alt/title.
                settings.getCaptionFromTitleOrAlt = false;

                if (!parseInt($container.data('lg-captions'), 10)) {
                    settings.subHtml = '';
                }

                var wantThumbs = !!parseInt($container.data('lg-thumbnails'), 10);
                if (typeof lgThumbnail !== 'undefined') {
                    if (wantThumbs) {
                        if (settings.plugins.indexOf(lgThumbnail) === -1) {
                            settings.plugins.push(lgThumbnail);
                        }
                    } else {
                        settings.plugins = settings.plugins.filter(function(p) { return p !== lgThumbnail; });
                    }
                }
                if (wantThumbs && $container.attr('data-lg-thumb-numbers') === '1') {
                    settings.addClass = (settings.addClass ? settings.addClass + ' ' : '') + 'ml-thumb-numbers';
                }
                if (wantThumbs) {
                    settings.thumbWidth   = 100;
                    settings.thumbHeight  = '80px';
                    settings.thumbMargin  = 4;
                    settings.exThumbImage = 'data-thumb';
                    // data-thumb already holds the poster; don't swap in YouTube's frame.
                    settings.loadYouTubeThumbnail = false;
                }

                if (!!parseInt($container.data('lg-zoom'), 10) && typeof lgZoom !== 'undefined') {
                    if (settings.plugins.indexOf(lgZoom) === -1) { settings.plugins.push(lgZoom); }
                } else if (typeof lgZoom !== 'undefined') {
                    settings.plugins = settings.plugins.filter(function(p) { return p !== lgZoom; });
                }

                if (!!parseInt($container.data('lg-fullscreen'), 10) && typeof lgFullscreen !== 'undefined') {
                    if (settings.plugins.indexOf(lgFullscreen) === -1) { settings.plugins.push(lgFullscreen); }
                }

                if (!!parseInt($container.data('lg-rotate'), 10) && typeof lgRotate !== 'undefined') {
                    if (settings.plugins.indexOf(lgRotate) === -1) { settings.plugins.push(lgRotate); }
                }

                if (!!parseInt($container.data('lg-share'), 10) && typeof lgShare !== 'undefined') {
                    if (settings.plugins.indexOf(lgShare) === -1) { settings.plugins.push(lgShare); }
                }

                if (!!parseInt($container.data('lg-autoplay'), 10) && typeof lgAutoplay !== 'undefined') {
                    if (settings.plugins.indexOf(lgAutoplay) === -1) { settings.plugins.push(lgAutoplay); }
                    settings.autoplay           = true;
                    settings.progressBar        = true;
                    settings.autoplayFirstVideo = false;
                    settings.autoplayInterval   = parseInt($container.data('lg-autoplay-interval'), 10) || 3000;
                }

                if (!!parseInt($container.data('lg-pager'), 10) && typeof lgPager !== 'undefined') {
                    if (settings.plugins.indexOf(lgPager) === -1) { settings.plugins.push(lgPager); }
                }

                if (!!parseInt($container.data('lg-hash'), 10) && typeof lgHash !== 'undefined') {
                    if (settings.plugins.indexOf(lgHash) === -1) { settings.plugins.push(lgHash); }
                }

                settings.swipeToClose = !!parseInt($container.data('lg-swipe-close'), 10);
                settings.mousewheel   = !!parseInt($container.data('lg-mousewheel'), 10);
                settings.keyPress     = !!parseInt($container.data('lg-keyboard'), 10);

                // Video playback. The attributes are only emitted for galleries that
                // hold a video, and an absent one leaves lg-video's own default alone
                // (autoplayFirstVideo and gotoNextSlideOnVideoEnd both default true).
                var videoFlag = function(attr) {
                    var raw = $container.attr(attr);
                    return (typeof raw === 'undefined') ? null : !!parseInt(raw, 10);
                };

                var videoAutoplay     = videoFlag('data-lg-video-autoplay');
                var videoAutoplayEach = videoFlag('data-lg-video-autoplay-each');
                var videoChain        = videoFlag('data-lg-video-chain');

                if (videoAutoplay !== null)     { settings.autoplayFirstVideo      = videoAutoplay; }
                if (videoAutoplayEach !== null) { settings.autoplayVideoOnSlide    = videoAutoplayEach; }
                if (videoChain !== null)        { settings.gotoNextSlideOnVideoEnd = videoChain; }

                return applyMobileSettings(settings);
            }

            var inlineLayoutPlugins = {
                carousel: []
            };

            var $mlInlineFsGallery = null;
            $(document).off('.mlInlineFs').on(
                'fullscreenchange.mlInlineFs webkitfullscreenchange.mlInlineFs mozfullscreenchange.mlInlineFs MSFullscreenChange.mlInlineFs',
                function() {
                    if (!$mlInlineFsGallery) { return; }
                    var inFullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement ||
                        document.mozFullScreenElement || document.msFullscreenElement);
                    var $gallery = $mlInlineFsGallery;
                    $gallery.find('.lg-container').first().toggleClass('lg-inline', !inFullscreen);
                    var inst = $gallery[0]._mlLgInstance;
                    if (inst && typeof inst.refreshOnResize === 'function') { inst.refreshOnResize(); }
                    if (!inFullscreen) { $mlInlineFsGallery = null; }
                }
            );

            function bindInlineTrigger($container, inlineGallery, dynamicEl) {
                var openModalAt = function(index) {
                    var modal = $container[0]._mlModalInstance;
                    if (!modal) {
                        var host = document.createElement('div');
                        host.className = 'ml-gallery-modal-host';
                        $container[0].appendChild(host);

                        var modalSettings = applyGallerySettings(getLightboxSettings(true), $container);
                        modalSettings.dynamic   = true;
                        modalSettings.dynamicEl = dynamicEl;
                        modalSettings.selector  = '';
                        modalSettings.hash      = false;

                        modal = lightGallery(host, modalSettings);
                        bindLividSlides(host);
                        bindToolbarExtras(host, modal, $container);
                        $container[0]._mlModalInstance = modal;
                    }
                    modal.openGallery(index);
                };

                var $stageButton = $container.find('.ml-gallery-stage-button');
                if ($stageButton.length) {
                    $stageButton.attr('aria-haspopup', 'dialog');
                    $stageButton.on('click', function(e) {
                        e.preventDefault();
                        openModalAt(inlineGallery.index || 0);
                    });
                    return;
                }

                // LG inline handles swipe, so only a press that did not drag counts as a click.
                var downX = 0;
                var downY = 0;
                $container.on('pointerdown.mlTrigger', '.lg-object', function(e) {
                    downX = e.clientX;
                    downY = e.clientY;
                });
                $container.on('click.mlTrigger', '.lg-object', function(e) {
                    if (Math.abs(e.clientX - downX) > 6 || Math.abs(e.clientY - downY) > 6) { return; }
                    e.preventDefault();
                    openModalAt(inlineGallery.index || 0);
                });

                // Keyboard path to the same action (WCAG 2.1.1): the carousel region
                // joins the tab order and Enter opens the current slide enlarged.
                var inlineRegion = inlineGallery.$container ? inlineGallery.$container.get() : null;
                if (inlineRegion) {
                    inlineRegion.setAttribute('tabindex', '0');
                    $(inlineRegion).on('keydown.mlTrigger', function(e) {
                        if (e.target !== inlineRegion || e.key !== 'Enter') { return; }
                        e.preventDefault();
                        openModalAt(inlineGallery.index || 0);
                    });
                }
            }

            $('.ml-gallery-container[data-ml-gallery]').filter(function() {
                return !$(this).hasClass('lg-initialized');
            }).each(function() {
                var $container = $(this);

                var mlLayout = $container.data('ml-layout');
                // An inline layout is the gallery itself, so it is built either way; the flag
                // only decides whether clicking it opens the modal on top.
                var lightboxOn = $container.data('ml-lightbox') !== 0;

                if ( inlineLayoutPlugins.hasOwnProperty( mlLayout ) ) {
                    var dynamicEl = [];
                    // Copy: inlineLayoutPlugins is shared, so per-container additions
                    // (and applyGallerySettings' own pushes) must not leak to the next gallery.
                    var inlinePlugins  = inlineLayoutPlugins[ mlLayout ].slice();
                    var hasInlineVideo = false;

                    $container.find('a[data-src], a[data-video]').each(function () {
                        var $a        = $(this);
                        var dataVideo = $a.attr('data-video');
                        var el;

                        if (dataVideo) {
                            // lightGallery JSON.parses a string `video` prop. src must be
                            // blank or it is treated as the slide source and video
                            // detection fails — same convention as the DOM-selector paths.
                            el = { src: '', video: dataVideo };
                            hasInlineVideo = true;
                        } else {
                            el = { src: $a.attr('data-src') };
                            if ($a.attr('data-iframe') === 'true') {
                                el.iframe = true;
                                el.downloadUrl = false;
                            }
                            if ($a.attr('data-download-url') === 'false') {
                                el.downloadUrl = false;
                            }
                            // A provider video (YouTube, Vimeo) keeps its watch URL as the
                            // src so lightGallery's own detection can embed it, and carries
                            // the poster separately rather than inside a video payload.
                            if ($a.attr('data-poster')) {
                                el.poster = $a.attr('data-poster');
                            }
                            if ($a.hasClass('ml-gallery-video') && $a.attr('data-iframe') !== 'true') {
                                hasInlineVideo = true;
                            }
                        }

                        if ($a.attr('data-thumb'))    { el.thumb   = $a.attr('data-thumb'); }
                        if ($a.attr('data-sub-html')) { el.subHtml = wrapMlCaptionText($a.attr('data-sub-html')); }
                        dynamicEl.push(el);
                    });

                    // This path passes plugins explicitly, so lgVideo never arrives
                    // via getBaseSettings(). Mirror it here when there is video to render.
                    var inlineWantsVideo = hasInlineVideo && typeof lgVideo !== 'undefined';
                    if (inlineWantsVideo && inlinePlugins.indexOf(lgVideo) === -1) {
                        inlinePlugins.push(lgVideo);
                    }

                    if (dynamicEl.length) {
                        var inlineBase = {
                            container       : $container[0],
                            dynamic         : true,
                            dynamicEl       : dynamicEl,
                            plugins         : inlinePlugins,
                            hash            : false,
                            closable        : false,
                            showMaximizeIcon: !!parseInt($container.data('lg-expand'), 10),
                            appendSubHtmlTo : '.lg-item',
                        };
                        if (inlineWantsVideo) {
                            inlineBase.videoMaxSize = '1280-720';
                        }

                        var inlineSettings = applyGallerySettings(inlineBase, $container);

                        // lightGallery binds its arrow keys on window and calls
                        // preventDefault, so an always-open inline carousel would
                        // swallow Left/Right everywhere on the page (text fields,
                        // scrolling, other widgets). Scope them to the carousel.
                        var inlineArrowKeys = inlineSettings.keyPress;
                        inlineSettings.keyPress = false;

                        try {
                            var inlineGallery = lightGallery($container[0], inlineSettings);
                            if (inlineArrowKeys) {
                                $container.on('keydown.mlInlineKeys', function(e) {
                                    var tag = e.target && e.target.tagName;
                                    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') { return; }
                                    if (inlineGallery.galleryItems.length < 2) { return; }
                                    if (e.key === 'ArrowLeft') {
                                        e.preventDefault();
                                        inlineGallery.goToPrevSlide();
                                    } else if (e.key === 'ArrowRight') {
                                        e.preventDefault();
                                        inlineGallery.goToNextSlide();
                                    }
                                });
                            }
                            $container[0]._mlLgInstance = inlineGallery;
                            bindLividSlides($container[0]);
                            bindToolbarExtras($container[0], inlineGallery, $container);
                            inlineGallery.openGallery();
                            $container.addClass('lg-initialized');

                            $container.on('click.mlInlineFs', '.lg-fullscreen', function() {
                                $mlInlineFsGallery = $container;
                            });

                            if (lightboxOn) {
                                bindInlineTrigger($container, inlineGallery, dynamicEl);
                            }
                        } catch (error) {
                            console.error('MetaSlider Lightbox: inline gallery init error:', error);
                        }
                    }
                    return;
                }

                if (!lightboxOn) {
                    // CSS already makes these unclickable (pointer-events: none), but the
                    // href kept them in the tab order, where Enter opened the raw file.
                    // Drop it so keyboard and mouse get the same, non-interactive tile.
                    $container.children('a[href]').removeAttr('href');
                    return;
                }

                var settings = getLightboxSettings(true);
                applyGallerySettings(settings, $container);

                var perGalleryButton = $container.attr('data-ml-show-button') === '1';

                if (perGalleryButton) {
                    var perIcon = $container.attr('data-ml-button-icon') === '1';
                    var perText = $container.attr('data-ml-button-text') || '';

                    // Re-runnable: processed anchors lose data-src, so a later call
                    // only picks up items the Load More reveal just unhid.
                    var ensureButtons = function() {
                        // .not('.ml-lightbox-button'): the injected buttons are themselves
                        // a[data-src], so a re-run would nest a button inside every button.
                        $container.find('a[data-src], a[data-video]').not('.ml-item-hidden').not('.ml-lightbox-button').each(function() {
                            var $a        = $(this);
                            var dataSrc   = $a.attr('data-src');
                            var dataVideo = $a.attr('data-video');
                            var $img      = $a.find('img').first();
                            var imgSrc    = getImageSrc($img) || dataSrc;
                            var alt       = $img.attr('alt') || '';

                            var btnLabel;
                            if (perIcon) {
                                btnLabel = '<svg class="ml-lightbox-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M21 9V3H15M21 3L13 11M10 5H7.8C6.11984 5 5.27976 5 4.63803 5.32698C4.07354 5.6146 3.6146 6.07354 3.32698 6.63803C3 7.27976 3 8.11984 3 9.8V16.2C3 17.8802 3 18.7202 3.32698 19.362C3.6146 19.9265 4.07354 20.3854 4.63803 20.673C5.27976 21 6.11984 21 7.8 21H14.2C15.8802 21 16.7202 21 17.362 20.673C17.9265 20.3854 18.3854 19.9265 18.673 19.362C19 18.7202 19 17.8802 19 16.2V14" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
                            } else {
                                btnLabel = perText || 'Open in Gallery';
                            }

                            var $btn = $('<a class="ml-lightbox-button ml-button-wordpress ml-button-wordpress-gallery" href="#">' + btnLabel + '</a>');
                            // A text button's accessible name must start with its visible
                            // text (WCAG 2.5.3 Label in Name); an icon has no visible text.
                            var visibleText = perIcon ? '' : $.trim($('<div>').html(btnLabel).text());
                            var nameStart   = visibleText || mlLightboxSettings.view_image_label || 'View image';
                            var btnAttrs = {
                                'data-thumb': $a.attr('data-thumb') || imgSrc,
                                'aria-label': nameStart + (alt ? ': ' + alt : ''),
                                'aria-haspopup': 'dialog',
                            };
                            if (dataVideo) {
                                // lightGallery maps both href and data-src onto the same
                                // internal "src" key, last DOM attribute wins. The button's
                                // own href="#" would otherwise be read as the slide src and
                                // fail lightGallery's video-URL detection, so data-src must
                                // be explicitly blanked (matches the pattern used for
                                // content-embedded videos elsewhere in this file).
                                btnAttrs['data-src'] = '';
                                btnAttrs['data-video'] = dataVideo;
                            } else {
                                btnAttrs['data-src'] = dataSrc;
                                if ($a.attr('data-iframe')) { btnAttrs['data-iframe'] = $a.attr('data-iframe'); }
                                if ($a.attr('data-download-url')) { btnAttrs['data-download-url'] = $a.attr('data-download-url'); }
                                // A provider video's poster lives on the anchor, so it has
                                // to move onto the button that becomes the slide source.
                                if ($a.attr('data-poster')) { btnAttrs['data-poster'] = $a.attr('data-poster'); }
                            }
                            $btn.attr(btnAttrs);
                            // The button becomes lightGallery's slide source (selector below),
                            // so carry the caption over or it would be dropped.
                            var subHtml = $a.attr('data-sub-html');
                            if (subHtml) {
                                $btn.attr('data-sub-html', sanitizeCaptionHtml(subHtml));
                            }
                            $a.css('position', 'relative').append($btn);

                            // Strip the wrapper link's own attributes so clicking the
                            // image itself doesn't navigate to the image URL.
                            $a.removeAttr('href').removeAttr('data-src').removeAttr('data-video').removeAttr('data-iframe').removeAttr('data-download-url').removeAttr('data-thumb').removeAttr('data-poster');
                        });
                    };
                    ensureButtons();
                    $container[0]._mlEnsureButtons = ensureButtons;
                    settings.selector = '.ml-lightbox-button';
                } else {
                    // Same href/data-src collision as ensureButtons above: the video
                    // anchor's own href (the raw .mp4 URL) would otherwise be read as
                    // the slide src and fail lightGallery's video-URL detection. Prep
                    // every video anchor up front (including still-hidden ones so
                    // Load More reveals need no extra wiring) — visibility is still
                    // gated by the :not(.ml-item-hidden) selector below.
                    $container.find('a[data-video]').attr('data-src', '');
                    settings.selector = 'a[data-src]:not(.ml-item-hidden), a[data-video]:not(.ml-item-hidden)';
                    // Tell assistive tech these links open a dialog, not a new page.
                    $container.find('a[data-src], a[data-video]').attr('aria-haspopup', 'dialog');
                }
                $container.find('.ml-gallery-stage-button').attr('aria-haspopup', 'dialog');

                var galleryCaptionTransition = $container.data('lg-caption-transition');
                $container.find('a[data-sub-html]').each(function() {
                    var $a = $(this);
                    if (galleryCaptionTransition && galleryCaptionTransition !== 'none') {
                        $a.attr('data-sub-html', wrapMlCaptionText($a.attr('data-sub-html')));
                    } else {
                        $a.attr('data-sub-html', sanitizeCaptionHtml($a.attr('data-sub-html')));
                    }
                });

                try {
                    $container[0]._mlLgInstance = lightGallery($container[0], settings);
                    bindLividSlides($container[0]);
                    bindToolbarExtras($container[0], $container[0]._mlLgInstance, $container);
                    $container.addClass('lg-initialized');
                } catch (error) {
                    console.error('MetaSlider Lightbox: Error initializing gallery shortcode:', error);
                }
            });
        }
    }

    function initLightboxEnabled($container, useButtonMode) {
        useButtonMode = useButtonMode || false;

        if ($container.hasClass('lg-initialized') || $container.data('lightgallery')) {
            return;
        }
        var $imageLinks = $container.find('a[data-src], a[data-video]');

        if ($imageLinks.length === 0) {
            var $images = $container.find('img');

            if ($images.length > 1) {
                $images.each(function() {
                    var $img = $(this);
                    var $figure = $img.closest('figure, div');
                    if ($figure.length === 0) $figure = $img.parent();

                    if ($figure.find('.ml-image-overlay, .ml-lightbox-button').length > 0 || $figure.hasClass('lg-initialized')) {
                        return;
                    }

                    var src = getImageSrc($img);
                    if (!src) return;

                    var fullUrl = removeWordPressSizeSuffix(src);

                    if (useButtonMode) {
                        var $button = $('<a href="#" class="ml-lightbox-button ml-button-manual ml-button-manual-gallery">' + getButtonText() + '</a>');
                        $button.attr({
                            'data-src': fullUrl,
                            'data-thumb': src
                        });
                        $figure.css('position', 'relative').append($button);
                    } else {
                        var $overlay = $('<a href="#" class="ml-image-overlay"></a>');
                        $overlay.attr({
                            'data-src': fullUrl,
                            'data-thumb': src
                        });

                        var altText = $img.attr('alt') || '';
                        addOverlayAccessibility($overlay, 'image', altText);

                        $figure.css('position', 'relative').prepend($overlay);
                    }
                });

                var gallerySettings = getLightboxSettings(true);
                gallerySettings.selector = useButtonMode ? '.ml-lightbox-button' : '.ml-image-overlay';

                try {
                    var instance = lightGallery($container[0], gallerySettings);
                    $container.addClass('lg-initialized');
                } catch (error) {
                    console.error('MetaSlider Lightbox: Error initializing manual gallery:', error);
                }
                return;
            }

            if (useButtonMode) {
                handleSingleElementWithButton($container);
            } else {
                handleSingleElement($container);
            }
            return;
        }

        var isGallery = $imageLinks.length > 1;


        var settings = getLightboxSettings(isGallery);

        try {
            var instance = lightGallery($container[0], settings);
            $container.addClass('lg-initialized');

        } catch (error) {
            console.error('MetaSlider Lightbox: Error initializing LightGallery:', error);
        }
    }

    /**
     * Handle single elements that don't have PHP-processed data-src links
     */
    function handleSingleElement($element) {
        var $target = null;
        var dataSrc = '';
        var dataThumb = '';
        var isVideo = false;

        if ($element.is('img')) {
            var src = getImageSrc($element);
            if (!src) return;

            var $wrapper = $('<div class="ml-lightbox-wrapper"></div>');
            $element.wrap($wrapper);
            $target = $element.parent();

            var fullUrl = removeWordPressSizeSuffix(src);

            $target.attr({
                'data-src': fullUrl,
                'data-thumb': src
            });

            var caption = extractCaption($element);
            if (caption) {
                $target.attr('data-sub-html', caption);
            }


        } else if ($element.is('a')) {
            var href = $element.attr('href');
            if (!href) return;

            $target = $element;
            var $img = $element.find('img').first();
            var imgSrc = $img.length ? getImageSrc($img) : href;

            isVideo = isVideoUrl(href);

            if (isVideo) {
                var videoUrl = getVideoUrl(href);
                $target.attr({
                    'data-src': videoUrl,
                    'data-thumb': imgSrc || getVideoThumbnail(href)
                });
            } else {
                $target.attr({
                    'data-src': href,
                    'data-thumb': imgSrc
                });
            }

            var caption = extractCaption($element);
            if (caption) {
                $target.attr('data-sub-html', caption);
            }

        } else {

            var $iframe = $element.find('iframe[src*="youtube"], iframe[src*="vimeo"]').first();
            var $video = $element.find('video').first();

            if ($iframe.length > 0) {
                var iframeSrc = $iframe.attr('src');

                var $overlay = $('<a href="#" class="ml-video-overlay"></a>');

                var videoUrl = getVideoUrl(iframeSrc);
                $overlay.attr({
                    'data-src': videoUrl,
                    // A Vimeo Embed block carries its thumbnail, which also works for unlisted videos.
                    'data-thumb': $element.attr('data-ml-thumb') || getVideoThumbnail(iframeSrc)
                });

                var caption = extractCaption($element);
                if (caption) {
                    $overlay.attr('data-sub-html', caption);
                }

                $element.css('position', 'relative').prepend($overlay);
                $target = $element;

                isVideo = true;

            } else if ($video.length > 0) {
                var videoSrc = $video.attr('src') || $video.find('source').first().attr('src');
                if (!videoSrc) return;

                var videoData = {
                    source: [{ src: videoSrc, type: getVideoType(videoSrc) }],
                    attributes: { preload: false, controls: true }
                };

                var $overlay = $('<a href="#" class="ml-video-overlay"></a>');

                $overlay.attr({
                    'data-src': '',
                    'data-video': JSON.stringify(videoData),
                    'data-thumb': $video.attr('poster') || 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAwIiBoZWlnaHQ9IjMwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZGRkIi8+PHRleHQgeD0iNTAlIiB5PSI1MCUiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIxOCIgZmlsbD0iIzk5OSIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZHk9Ii4zZW0iPjQwMHgzMDA8L3RleHQ+PC9zdmc+'
                });

                var caption = extractCaption($element);
                if (caption) {
                    $overlay.attr('data-sub-html', caption);
                }

                $element.css('position', 'relative').prepend($overlay);
                $target = $element;

                isVideo = true;

            } else {
                var $img = $element.find('img').first();
                if (!$img.length) return;

                var src = getImageSrc($img);
                if (!src) return;

                var fullUrl = removeWordPressSizeSuffix(src);

                if ($element.hasClass('wp-lightbox-container')) {
                    var $overlay = $('<a href="#" class="ml-image-overlay"></a>');

                    $overlay.attr({
                        'data-src': fullUrl,
                        'data-thumb': src
                    });

                    var caption = extractCaption($element);
                    if (caption) {
                        $overlay.attr('data-sub-html', caption);
                    }

                    var altText = $img.attr('alt') || '';
                    addOverlayAccessibility($overlay, 'image', altText);

                    $element.css('position', 'relative').prepend($overlay);
                    $target = $element;

                } else {
                    $target = $element;
                    $target.attr({
                        'data-src': fullUrl,
                        'data-thumb': src
                    });

                    var caption = extractCaption($element);
                    if (caption) {
                        $target.attr('data-sub-html', caption);
                    }

                }
            }
        }

        if (!$target) return;

        var settings = getLightboxSettings(false);

        if (isVideo && $target.find('.ml-video-overlay').length > 0) {
            settings.selector = '.ml-video-overlay';
        } else if (!isVideo && $target.find('.ml-image-overlay').length > 0) {
            settings.selector = '.ml-image-overlay';
        } else {
            settings.selector = 'this';
        }

        try {
            var instance = lightGallery($target[0], settings);
            $target.addClass('lg-initialized');

        } catch (error) {
            console.error('MetaSlider Lightbox: Error initializing single lightbox:', error);
        }
    }

    /**
     * Handle single elements that need button mode instead of overlay mode
     */
    function handleSingleElementWithButton($element) {
        if ($element.hasClass('lg-initialized') || $element.data('lightgallery')) {
            return;
        }

        var $button = null;

        if ($element.is('img')) {
            var src = getImageSrc($element);
            if (!src) return;

            var fullUrl = removeWordPressSizeSuffix(src);

            $button = $('<a class="ml-lightbox-button ml-button-manual ml-button-manual-single-img" href="#">' + getButtonText() + '</a>');

            $button.attr({
                'data-src': fullUrl,
                'data-thumb': src
            });

            var caption = extractCaption($element);
            if (caption) {
                $button.attr('data-sub-html', caption);
            }

            $element.wrap('<div style="position: relative; display: inline-block;"></div>');
            $element.parent().append($button);

            var settings = getLightboxSettings(false);
            settings.selector = '.ml-lightbox-button';

            try {
                var instance = lightGallery($element.parent()[0], settings);
                $element.parent().addClass('lg-initialized');
            } catch (error) {
                console.error('MetaSlider Lightbox: Error initializing button mode for manual lightbox:', error);
            }

        } else if ($element.is('a')) {
            var href = $element.attr('href');
            if (!href) return;

            var $img = $element.find('img').first();
            var imgSrc = $img.length > 0 ? getImageSrc($img) : '';

            var isVideo = isVideoUrl(href);

            if (isVideo) {
                var videoUrl = getVideoUrl(href);
                $button = $('<a class="ml-lightbox-button ml-button-manual ml-button-manual-single-video" href="#">' + getButtonText() + '</a>');

                $button.attr({
                    'data-src': videoUrl,
                    'data-thumb': imgSrc || getVideoThumbnail(href)
                });
            } else {
                $button = $('<a class="ml-lightbox-button ml-button-manual ml-button-manual-single-link" href="#">' + getButtonText() + '</a>');

                $button.attr({
                    'data-src': href,
                    'data-thumb': imgSrc
                });
            }

            var caption = extractCaption($element);
            if (caption) {
                $button.attr('data-sub-html', caption);
            }

            $element.css('position', 'relative').append($button);

            var settings = getLightboxSettings(false);
            settings.selector = '.ml-lightbox-button';

            try {
                var instance = lightGallery($element[0], settings);
                $element.addClass('lg-initialized');
            } catch (error) {
                console.error('MetaSlider Lightbox: Error initializing button mode for manual lightbox:', error);
            }

        } else {

            var $existingButton = $element.find('.ml-lightbox-button').first();
            if ($existingButton.length > 0) {
                var settings = getLightboxSettings(false);
                settings.selector = '.ml-lightbox-button';

                try {
                    var instance = lightGallery($element[0], settings);
                    $element.addClass('lg-initialized');
                } catch (error) {
                    console.error('MetaSlider Lightbox: Error initializing existing button:', error);
                }
                return;
            }

            var $img = $element.find('img').first();
            var $iframe = $element.find('iframe[src*="youtube"], iframe[src*="vimeo"]').first();
            var $video = $element.find('video').first();

            if ($img.length > 0) {
                var src = getImageSrc($img);
                if (src) {
                    var fullUrl = removeWordPressSizeSuffix(src);

                    $button = $('<a class="ml-lightbox-button ml-button-manual ml-button-manual-container-img" href="#">' + getButtonText() + '</a>');

                    $button.attr({
                        'data-src': fullUrl,
                        'data-thumb': src
                    });
                }
            } else if ($iframe.length > 0) {
                var iframeSrc = $iframe.attr('src');
                if (iframeSrc) {
                    var videoUrl = getVideoUrl(iframeSrc);

                    $button = $('<a class="ml-lightbox-button ml-button-manual ml-button-manual-container-iframe" href="#">' + getButtonText() + '</a>');

                    $button.attr({
                        'data-src': videoUrl,
                        'data-thumb': $element.attr('data-ml-thumb') || getVideoThumbnail(iframeSrc)
                    });
                }
            } else if ($video.length > 0) {
                var videoSrc = $video.attr('src') || $video.find('source').first().attr('src');
                if (videoSrc) {
                    $button = $('<a class="ml-lightbox-button ml-button-manual ml-button-manual-container-video" href="#">' + getButtonText() + '</a>');

                    var videoData = {
                        source: [{
                            src: videoSrc,
                            type: getVideoType(videoSrc)
                        }],
                        attributes: {
                            preload: false,
                            controls: true
                        }
                    };

                    $button.attr({
                        'data-src': '',
                        'data-video': JSON.stringify(videoData),
                        'data-thumb': $video.attr('poster') || 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAwIiBoZWlnaHQ9IjMwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZGRkIi8+PHRleHQgeD0iNTAlIiB5PSI1MCUiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIxOCIgZmlsbD0iIzk5OSIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZHk9Ii4zZW0iPjQwMHgzMDA8L3RleHQ+PC9zdmc+'
                    });
                }
            }

            if ($button) {
                var caption = extractCaption($element);
                if (caption) {
                    $button.attr('data-sub-html', caption);
                }

                $element.css('position', 'relative').append($button);

                var settings = getLightboxSettings(false);
                settings.selector = '.ml-lightbox-button';

                try {
                    var instance = lightGallery($element[0], settings);
                    $element.addClass('lg-initialized');
                } catch (error) {
                    console.error('MetaSlider Lightbox: Error initializing button mode for manual lightbox:', error);
                }
            }
        }
    }

    // lightGallery's own mobileSettings default drops the close icon, the arrows
    // and download on iOS/Android, overriding whatever was configured here.
    function applyMobileSettings(settings) {
        settings.mobileSettings = {
            controls: settings.controls,
            showCloseIcon: true,
            download: settings.download
        };

        return settings;
    }

    /**
     * Get LightGallery settings based on admin configuration
     */
    function getLightboxSettings(isGallery) {
        var metasliderOptions = mlLightboxSettings.metaslider_options || {};

        var settings = {
            selector: 'a[data-src]',
            mode: 'lg-fade',
            speed: 350,
            download: false,
            counter: isGallery,
            closable: true,
            closeOnTap: true,
            controls: !!metasliderOptions.show_arrows,
            plugins: [],
            escapeKey: true,
            keyPress: true,
            mousewheel: true,
            allowMediaOverlap: false,
            ariaLabelledby: '',
            ariaDescribedby: ''
        };

        // Feed WordPress-translated labels into lightGallery's built-in UI
        // (close, prev/next, download, etc.), which are hardcoded English by default.
        if (mlLightboxSettings.lg_strings) {
            settings.strings = mlLightboxSettings.lg_strings;
        }

        if (typeof _mlLk !== 'undefined') {
            settings.licenseKey = _mlLk;
        }

        if (!shouldShowCaptions()) {
            settings.subHtml = '';
            settings.getCaptionFromTitleOrAlt = false;
        }

        if (isGallery && metasliderOptions.show_thumbnails && typeof lgThumbnail !== 'undefined') {
            settings.plugins.push(lgThumbnail);
            settings.thumbWidth = 100;
            settings.thumbHeight = '80px';
            settings.thumbMargin = 4;
            settings.exThumbImage = 'data-thumb';
        }

        if (typeof lgVideo !== 'undefined') {
            settings.plugins.push(lgVideo);
            settings.videoMaxSize = '1280-720';
        }

        if (typeof window.MetaSliderLightboxPro !== 'undefined' &&
            typeof window.MetaSliderLightboxPro.enhanceSettings === 'function') {
            settings = window.MetaSliderLightboxPro.enhanceSettings(settings, null);
        }

        return applyMobileSettings(settings);
    }

    /**
     * Remove WordPress image size suffix to get full-size image URL
     */
    function removeWordPressSizeSuffix(url) {
        if (!url) return '';
        return url.replace(/-\d+x\d+(\.[^.]+)$/, '$1');
    }

    /**
     * Image URL, preferring MetaSlider's lazy load data-ms-src over its placeholder src
     *
     * @since 2.39.0
     */
    function getImageSrc($img) {
        return $img.attr('data-ms-src') || $img.attr('src');
    }

    function getSlideImageLink($slide) {
        return $slide.find('a').has('img').first();
    }

    function slideHasCustomLink($slide) {
        var href = $.trim(getSlideImageLink($slide).attr('href') || '');

        return href !== '' && href !== '#' && href.toLowerCase().indexOf('javascript:') !== 0;
    }

    /**
     * Check if URL is a video URL
     */
    function isVideoUrl(url) {
        if (!url) return false;

        return /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/|vimeo\.com\/(?:video\/)?|\.(?:mp4|webm|ogg|mov|avi)(?:\?|$))/i.test(url);
    }

    /**
     * Get video URL in format that LightGallery expects
     * LightGallery automatically detects and handles YouTube/Vimeo URLs
     */
    function getVideoUrl(url) {
        if (!url) return '';

        var youtubeMatch = url.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/);
        if (youtubeMatch) {
            return 'https://www.youtube.com/watch?v=' + youtubeMatch[1];
        }

        var vimeoMatch = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
        if (vimeoMatch) {
            return getVimeoWatchUrl(vimeoMatch[1], getVimeoHash(url));
        }

        return url;
    }

    /**
     * Privacy hash of an unlisted Vimeo video, from vimeo.com/{id}/{hash} or
     * player.vimeo.com/video/{id}?h={hash}. The path hash wins over the query.
     *
     * @since 2.39.1
     * @param {string} url Vimeo watch or player URL.
     * @return {string} The hash, or '' for a public video.
     */
    function getVimeoHash(url) {
        if (!url) return '';

        var pathMatch = url.match(/vimeo\.com\/(?:video\/|videos\/)?\d+\/([0-9a-f]{1,32})(?=[\/?#&]|$)/i);
        if (pathMatch) {
            return pathMatch[1];
        }

        var queryMatch = url.match(/[?&](?:amp;|#0?38;)?h=([0-9a-f]{1,32})(?=[&#]|$)/i);
        return queryMatch ? queryMatch[1] : '';
    }

    /**
     * Vimeo watch URL that lightGallery can play. lightGallery turns the
     * second path segment into the player's h= parameter, which unlisted
     * videos need.
     *
     * @since 2.39.1
     * @param {string} id   Numeric video ID.
     * @param {string} hash Privacy hash, or '' for a public video.
     * @return {string}
     */
    function getVimeoWatchUrl(id, hash) {
        return 'https://vimeo.com/' + id + (hash ? '/' + hash : '');
    }

    /**
     * Privacy hash of a MetaSlider Vimeo slide, read from the player URL in the
     * slide's data-url, or from a vimeo.com link in the slide.
     *
     * @since 2.39.1
     * @param {jQuery} $slide Slide element.
     * @return {string}
     */
    function getVimeoSlideHash($slide) {
        var hash = getVimeoHash($slide.find('div.vimeo').first().attr('data-url'));
        if (!hash) {
            hash = getVimeoHash($slide.find('a[href*="vimeo.com"]').first().attr('href'));
        }
        return hash;
    }

    /**
     * Get video thumbnail URL
     */
    function getVideoThumbnail(url) {
        if (!url) return '';

        var youtubeMatch = url.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/);
        if (youtubeMatch) {
            return 'https://img.youtube.com/vi/' + youtubeMatch[1] + '/maxresdefault.jpg';
        }

        var vimeoMatch = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
        if (vimeoMatch) {
            return 'https://vumbnail.com/' + vimeoMatch[1] + '.jpg';
        }

        return '';
    }

    /**
     * Initialize a WordPress "Enlarge on Click" gallery
     */
    function initWordPressGallery($gallery, useButtonMode) {
        useButtonMode = useButtonMode || false;

        var $wpImagesOld = $gallery.find('.wp-lightbox-container img[data-wp-on], .wp-lightbox-container img[data-wp-interactive]');
        var $wpContainersNew = $gallery.find('.wp-lightbox-container[data-wp-interactive="core/image"]');

        var $allContainers = $();

        $wpImagesOld.each(function() {
            $allContainers = $allContainers.add($(this).closest('.wp-lightbox-container'));
        });

        $allContainers = $allContainers.add($wpContainersNew);

        if ($allContainers.length <= 1) return;

        $allContainers.each(function() {
            var $figure = $(this);
            var $img = $figure.find('img').first();

            if ($figure.find('.ml-image-overlay, .ml-lightbox-button').length > 0 || $figure.hasClass('lg-initialized')) {
                return;
            }

            var src = getImageSrc($img);
            if (!src) return;

            var fullUrl = removeWordPressSizeSuffix(src);

            if (useButtonMode) {
                var $button = $('<a href="#" class="ml-lightbox-button ml-button-manual ml-button-manual-gallery">' + getButtonText() + '</a>');
                $button.attr({
                    'data-src': fullUrl,
                    'data-thumb': src
                });
                $figure.css('position', 'relative').append($button);
            } else {
                var $overlay = $('<a href="#" class="ml-image-overlay"></a>');
                $overlay.attr({
                    'data-src': fullUrl,
                    'data-thumb': src
                });

                var altText = $img.attr('alt') || '';
                addOverlayAccessibility($overlay, 'image', altText);

                $figure.css('position', 'relative').prepend($overlay);
            }
        });

        var gallerySettings = getLightboxSettings(true);
        gallerySettings.selector = useButtonMode ? '.ml-lightbox-button' : '.ml-image-overlay';

        gallerySettings.galleryId = 'ml-gallery-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);

        try {
            var instance = lightGallery($gallery[0], gallerySettings);
            $gallery.addClass('lg-initialized');

        } catch (error) {
            console.error('MetaSlider Lightbox: Error initializing WordPress gallery:', error);
        }
    }


    /**
     * Initialize a classic [gallery] shortcode gallery
     */
    function initClassicGallery($gallery) {
        // Only links to an image file belong in the set. With the default
        // [gallery] link="attachment" (or link="none"), the links go to HTML
        // attachment pages, which lightGallery cannot show as a slide.
        var imageUrl = /\.(jpe?g|png|gif|webp|avif|bmp|svg)(\?.*)?$/i;
        var $galleryLinks = $gallery.find('a.ml-gallery-lightbox').filter(function() {
            var $a = $(this);
            return imageUrl.test($a.attr('data-src') || $a.attr('href') || '');
        });

        if ($galleryLinks.length <= 1) return;

        $galleryLinks.each(function() {
            var $link = $(this);
            var $img = $link.find('img').first();

            $link.addClass('ml-classic-gallery-item');

            // "Override enlarge on click" may already have set data-src. Keep it,
            // but still fill in the thumbnail and caption below.
            if (!$link.attr('data-src')) {
                var href = $link.attr('href');
                var src = getImageSrc($img);
                if (!href) return;
                $link.attr({
                    'data-src': href,
                    'data-thumb': src || href
                });
            } else if (!$link.attr('data-thumb')) {
                $link.attr('data-thumb', getImageSrc($img) || $link.attr('data-src'));
            }

            if ($link.attr('data-sub-html')) {
                return;
            }

            var caption = escapeHtml($img.attr('alt') || $img.attr('title') || '');
            var $figcaption = $link.closest('.gallery-item').find('figcaption, .wp-caption-text');
            if ($figcaption.length > 0) {
                caption = escapeHtml($figcaption.text().trim());
            }

            if (caption) {
                $link.attr('data-sub-html', '<div class="lg-sub-html"><p>' + caption + '</p></div>');
            }
        });

        var gallerySettings = getLightboxSettings(true);
        gallerySettings.selector = 'a.ml-classic-gallery-item';

        gallerySettings.galleryId = 'ml-gallery-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);

        try {
            var instance = lightGallery($gallery[0], gallerySettings);
            $gallery.addClass('lg-initialized');

        } catch (error) {
            console.error('MetaSlider Lightbox: Error initializing classic gallery:', error);
        }
    }

    /**
     * Initialize a single WordPress "Enlarge on Click" image with overlay approach
     */
    function initWordPressEnlargeOnClick($img) {
        var $figure = $img.closest('.wp-lightbox-container');

        var src = getImageSrc($img);
        if (!src) return;

        var fullUrl = removeWordPressSizeSuffix(src);

        var $overlay = $('<a href="#" class="ml-image-overlay"></a>');

        $overlay.attr({
            'data-src': fullUrl,
            'data-thumb': src
        });

        var caption = extractCaption($img);
        if (caption) {
            $overlay.attr('data-sub-html', caption);
        }

        var altText = $img.attr('alt') || '';
        addOverlayAccessibility($overlay, 'image', altText);

        var $wpButton = $figure.find('button[data-wp-on], button.lightbox-trigger, button[data-wp-interactive]');
        $wpButton.remove();

        $figure.css('position', 'relative').prepend($overlay);

        var settings = getLightboxSettings(false);
        settings.selector = '.ml-image-overlay';

        try {
            var instance = lightGallery($figure[0], settings);
            $figure.addClass('lg-initialized');

        } catch (error) {
            console.error('MetaSlider Lightbox: Error initializing Enlarge on Click overlay:', error);
        }
    }

    /**
     * Initialize a single WordPress "Enlarge on Click" image with button approach
     */
    function initWordPressEnlargeOnClickWithButton($img) {
        var $figure = $img.closest('.wp-lightbox-container');

        var src = getImageSrc($img);
        if (!src) return;

        var fullUrl = removeWordPressSizeSuffix(src);

        var $button = $('<a class="ml-lightbox-button ml-button-wordpress ml-button-wordpress-enlarge-single" href="#">' + getButtonText() + '</a>');

        $button.attr({
            'data-src': fullUrl,
            'data-thumb': src
        });

        var caption = extractCaption($img);
        if (caption) {
            $button.attr('data-sub-html', caption);
        }

        var $wpButton = $figure.find('button[data-wp-on], button.lightbox-trigger, button[data-wp-interactive]');
        $wpButton.remove();

        $figure.css('position', 'relative').append($button);

        var settings = getLightboxSettings(false);
        settings.selector = '.ml-lightbox-button';

        try {
            var instance = lightGallery($figure[0], settings);
            $figure.addClass('lg-initialized');

        } catch (error) {
            console.error('MetaSlider Lightbox: Error initializing Enlarge on Click button:', error);
        }
    }

    /**
     * Initialize a "Link to Media File" gallery
     */
    function initLinkToMediaGallery($gallery, useButtonMode) {
        var $mediaLinks = $gallery.find('a[href*=".jpg"], a[href*=".jpeg"], a[href*=".png"], a[href*=".gif"], a[href*=".webp"]').filter(function() {
            return $(this).find('img').length > 0;
        });

        if ($mediaLinks.length <= 1) return;

        if (useButtonMode) {
            $mediaLinks.each(function() {
                var $link = $(this);
                var href = $link.attr('href');
                var $img = $link.find('img').first();
                var imgSrc = getImageSrc($img);

                if (!href || !imgSrc) return;

                var $button = $('<a class="ml-lightbox-button ml-button-wordpress ml-button-wordpress-link-to-media-single" href="#">' + getButtonText() + '</a>');
                $button.attr({
                    'data-src': href,
                    'data-thumb': imgSrc
                });

                var caption = extractCaption($img);
                if (caption) {
                    $button.attr('data-sub-html', caption);
                }

                $link.parent().append($button);
            });

            var gallerySettings = getLightboxSettings(true);
            gallerySettings.selector = '.ml-lightbox-button';

        } else {
            $mediaLinks.each(function() {
                var $link = $(this);
                var href = $link.attr('href');
                var $img = $link.find('img').first();
                var imgSrc = getImageSrc($img);

                if (!href || !imgSrc) return;

                $link.attr({
                    'data-src': href,
                    'data-thumb': imgSrc
                });

                var caption = extractCaption($img);
                if (caption) {
                    $link.attr('data-sub-html', caption);
                }
            });

            var gallerySettings = getLightboxSettings(true);
            gallerySettings.selector = 'a[data-src]';
        }

        try {
            var instance = lightGallery($gallery[0], gallerySettings);
            $gallery.addClass('lg-initialized');

        } catch (error) {
            console.error('MetaSlider Lightbox: Error initializing "Link to Media File" gallery:', error);
        }
    }

    /**
     * Initialize a plain image gallery (no links, no WordPress lightbox)
     */
    function initPlainImageGallery($gallery, useButtonMode) {
        var $images = $gallery.find('img');

        if ($images.length <= 1) return;

        if (useButtonMode) {
            $images.each(function() {
                var $img = $(this);
                var imgSrc = getImageSrc($img);

                if (!imgSrc) return;

                var fullUrl = removeWordPressSizeSuffix(imgSrc);

                var $figure = $img.closest('.wp-block-image');
                if ($figure.length === 0) {
                    $figure = $img.parent();
                }

                $figure.attr({
                    'data-src': fullUrl,
                    'data-thumb': imgSrc
                });

                var caption = extractCaption($img);
                if (caption) {
                    $figure.attr('data-sub-html', caption);
                }

                var $button = $('<a href="#" class="ml-lightbox-button ml-button-wordpress ml-button-wordpress-plain-gallery" data-src="' + fullUrl + '" data-thumb="' + imgSrc + '">' + getButtonText() + '</a>');
                if (caption) {
                    $button.attr('data-sub-html', caption);
                }

                $figure.css('position', 'relative').append($button);
            });

            var gallerySettings = getLightboxSettings(true);
            gallerySettings.selector = '.ml-lightbox-button';

        } else {
            $images.each(function() {
                var $img = $(this);
                var imgSrc = getImageSrc($img);

                if (!imgSrc) return;

                var fullUrl = removeWordPressSizeSuffix(imgSrc);

                var $wrapper = $('<a href="#" data-src="' + fullUrl + '" data-thumb="' + imgSrc + '"></a>');

                var caption = extractCaption($img);
                if (caption) {
                    $wrapper.attr('data-sub-html', caption);
                }

                $img.wrap($wrapper);
            });

            var gallerySettings = getLightboxSettings(true);
            gallerySettings.selector = 'a[data-src]';
        }

        try {
            var instance = lightGallery($gallery[0], gallerySettings);
            $gallery.addClass('lg-initialized');

        } catch (error) {
            console.error('MetaSlider Lightbox: Error initializing plain image gallery:', error);
        }
    }

    /**
     * Initialize a single "Link to Media File" image
     */
    function initLinkToMediaFile($link) {
        var href = safeImageHref($link.attr('href'));
        var $img = $link.find('img').first();
        var imgSrc = getImageSrc($img);

        if (!href || !imgSrc) return;

        var altText = $img.attr('alt') || '';
        var ariaLabel = 'View image' + (altText ? ': ' + altText : '');

        $link.attr({
            'data-src': href,
            'data-thumb': imgSrc,
            'aria-label': ariaLabel
        });

        var caption = extractCaption($img);
        if (caption) {
            $link.attr('data-sub-html', caption);
        }

        var settings = getLightboxSettings(false);
        settings.selector = 'this';

        try {
            var instance = lightGallery($link[0], settings);
            $link.addClass('lg-initialized');

        } catch (error) {
            console.error('MetaSlider Lightbox: Error initializing "Link to Media File" image:', error);
        }
    }

    /**
     * Initialize a single "Link to Media File" image with button approach
     */
    function initLinkToMediaFileWithButton($link) {
        var href = safeImageHref($link.attr('href'));
        var $img = $link.find('img').first();
        var imgSrc = getImageSrc($img);

        if (!href || !imgSrc) return;

        var altText = $img.attr('alt') || '';
        var ariaLabel = 'View image' + (altText ? ': ' + altText : '');

        var $button = $('<a class="ml-lightbox-button ml-button-wordpress ml-button-wordpress-link-to-media-single-img" href="#">' + getButtonText() + '</a>');

        $button.attr({
            'data-src': href,
            'data-thumb': imgSrc,
            'aria-label': ariaLabel
        });

        var caption = extractCaption($img);
        if (caption) {
            $button.attr('data-sub-html', caption);
        }

        $link.attr('aria-label', ariaLabel);

        $link.css('position', 'relative').append($button);

        var settings = getLightboxSettings(false);
        settings.selector = '.ml-lightbox-button';

        try {
            var instance = lightGallery($link[0], settings);
            $link.addClass('lg-initialized');

        } catch (error) {
            console.error('MetaSlider Lightbox: Error initializing "Link to Media File" button:', error);
        }
    }

    /**
     * Initialize a featured image lightbox where the outer <a> links to the post
     * and data-src holds the image URL for the lightbox
     */
    function initFeaturedImageWithButton($link) {
        var dataSrc = $link.attr('data-src');
        var $img = $link.find('img').first();
        var imgSrc = getImageSrc($img);

        if (!dataSrc || !imgSrc) return;

        var altText = $img.attr('alt') || '';
        var ariaLabel = 'View image' + (altText ? ': ' + altText : '');

        var $button = $('<a class="ml-lightbox-button ml-button-wordpress ml-button-wordpress-link-to-media-single-img" href="#">' + getButtonText() + '</a>');
        $button.attr({
            'data-src': dataSrc,
            'data-thumb': imgSrc,
            'aria-label': ariaLabel
        });

        $link.attr('aria-label', ariaLabel).css('position', 'relative').append($button);

        var settings = getLightboxSettings(false);
        settings.selector = '.ml-lightbox-button';

        try {
            lightGallery($link[0], settings);
            $link.addClass('lg-initialized');
        } catch (error) {
            console.error('MetaSlider Lightbox: Error initializing featured image lightbox:', error);
        }
    }

    /**
     * Initialize a featured image lightbox without a button — clicking the link opens the lightbox directly
     */
    function initFeaturedImage($link) {
        var dataSrc = $link.attr('data-src');
        var $img = $link.find('img').first();
        var imgSrc = getImageSrc($img);

        if (!dataSrc || !imgSrc) return;

        var altText = $img.attr('alt') || '';
        $link.attr('aria-label', 'View image' + (altText ? ': ' + altText : ''));

        var settings = getLightboxSettings(false);
        settings.selector = 'this';

        try {
            lightGallery($link[0], settings);
            $link.addClass('lg-initialized');
        } catch (error) {
            console.error('MetaSlider Lightbox: Error initializing featured image lightbox:', error);
        }
    }

    /**
     * Initialize MetaSlider lightbox functionality
     * Based on settings from ml-lightgallery-init.js but simplified for integration
     */
    function initMetaSlider() {
        var $sliders = $('.metaslider, [class*="ml-slider-lightbox-"]');

        if ($sliders.length === 0) {
            return;
        }


        $sliders.each(function() {
            var $slider = $(this);

            if ($slider.hasClass('lg-initialized')) {
                return;
            }

            var sliderId = $slider.attr('id');

            if (!sliderId) {
                var $firstSlide = $slider.find('li').first();
                var slideClass = $firstSlide.attr('class');
                if (slideClass) {
                    var classMatch = slideClass.match(/slider-(\d+)/);
                    if (classMatch) {
                        sliderId = classMatch[1];
                    }
                }

                if (!sliderId) {
                    var $firstImg = $firstSlide.find('img').first();
                    var imgClass = $firstImg.attr('class');
                    if (imgClass) {
                        var imgClassMatch = imgClass.match(/slider-(\d+)/);
                        if (imgClassMatch) {
                            sliderId = imgClassMatch[1];
                        }
                    }
                }
            }

            if (sliderId) {
                var matches = sliderId.match(/(\d+)/);
                if (matches) {
                    sliderId = matches[1];
                }
            }


            if (typeof mlLightboxSettings !== 'undefined' && mlLightboxSettings.slider_settings && sliderId) {
                var sliderSettings = mlLightboxSettings.slider_settings[sliderId];
                if (sliderSettings && sliderSettings.lightbox_enabled === false) {
                    return;
                }
            }

            var showButton = resolveSliderButton(sliderId);

            if (showButton) {
                initMetaSliderButtonMode($slider, sliderId);
            } else {
                initMetaSliderDirectMode($slider, sliderId);
            }
        });
    }

    /**
     * Read a per-slider boolean override (true/false) from slider_settings.
     * PHP sends true/false/null where null means "use global default".
     * Returns the per-slider value when set, otherwise calls globalFn().
     */
    function resolveSliderSetting(sliderId, key, globalFn) {
        var perSlider = mlLightboxSettings.slider_settings &&
                        sliderId &&
                        mlLightboxSettings.slider_settings[sliderId];
        var val = perSlider ? perSlider[key] : null;
        if (val === true)  { return true; }
        if (val === false) { return false; }
        return globalFn();
    }

    function resolveSliderCaptions(sliderId) {
        return resolveSliderSetting(sliderId, 'lightbox_captions', shouldShowCaptions);
    }

    function resolveSliderNavigation(sliderId) {
        return resolveSliderSetting(sliderId, 'lightbox_navigation', function() {
            return (mlLightboxSettings.metaslider_options || {}).show_arrows !== false;
        });
    }

    /**
     * Unified "how visitors open images" mode for a slider: 'image'|'icon'|'button'.
     * PHP sends slider_settings[id].lightbox_open_with as one of those three
     * strings, or null to fall back to the global show/icon settings.
     * 
     * @since 2.35
     */
    function resolveSliderOpenWith(sliderId) {
        var perSlider = mlLightboxSettings.slider_settings &&
                        sliderId &&
                        mlLightboxSettings.slider_settings[sliderId];
        var mode = perSlider ? perSlider.lightbox_open_with : null;
        if (mode === 'image' || mode === 'icon' || mode === 'button') {
            return mode;
        }

        var opts = mlLightboxSettings.metaslider_options || {};
        if (opts.show_lightbox_button === false) {
            return 'image';
        }
        return opts.use_icon_instead_of_button ? 'icon' : 'button';
    }

    function resolveSliderButton(sliderId) {
        return resolveSliderOpenWith(sliderId) !== 'image';
    }

    function resolveSliderIcon(sliderId) {
        return resolveSliderOpenWith(sliderId) === 'icon';
    }

    /**
     * Initialize MetaSlider in button mode
     */
    function initMetaSliderButtonMode($slider, sliderId) {
        _metasliderButtonSliderId = sliderId;
        try {
            var $slides = $slider.find('li').not('.clone').not('.flex-control-nav li, .flex-control-thumbs li, .filmstrip li, li.ms-thumb');
            var buttonsAdded = 0;

            $slides.each(function() {
                var $slide = $(this);
                var $button = null;

                if ($slide.find('.ml-lightbox-button').length > 0) {
                    return;
                }

                if ($slide.hasClass('ms-youtube')) {
                    $button = createYouTubeButton($slide);
                } else if ($slide.hasClass('ms-vimeo')) {
                    $button = createVimeoButton($slide);
                } else if ($slide.hasClass('ms-external-video')) {
                    $button = createExternalVideoButton($slide);
                } else if ($slide.hasClass('ms-local-video')) {
                    $button = createLocalVideoButton($slide);
                } else if ($slide.hasClass('ms-postfeed')) {
                    $button = createPostFeedButton($slide);
                } else if ($slide.hasClass('ms-layer')) {
                    $button = createLayerButton($slide);
                } else if ($slide.hasClass('ms-custom-html')) {
                    $button = createCustomHtmlButton($slide);
                } else {
                    $button = createImageButton($slide);
                }

                if ($button) {
                    $slide.css('position', 'relative').append($button);
                    buttonsAdded++;
                }
            });

            if (buttonsAdded > 0) {
                var settings = getLightboxSettings(buttonsAdded > 1);
                settings.selector = '.ml-lightbox-button';

                if (!resolveSliderCaptions(sliderId)) {
                    settings.subHtml = '';
                    settings.getCaptionFromTitleOrAlt = false;
                    $slider.find('.ml-lightbox-button').removeAttr('data-sub-html');
                }

                settings.controls = resolveSliderNavigation(sliderId);

                try {
                    lightGallery($slider[0], settings);
                    $slider.addClass('lg-initialized');
                } catch (error) {
                    console.error('MetaSlider Lightbox: Error initializing button mode:', error);
                }
            }
        } finally {
            _metasliderButtonSliderId = null;
        }
    }

    /**
     * Initialize MetaSlider in direct-click mode
     */
    function initMetaSliderDirectMode($slider, sliderId) {

        var $slides = $slider.find('li').not('.clone').not('.flex-control-nav li, .flex-control-thumbs li, .filmstrip li, li.ms-thumb');
        var linksAdded = 0;

        $slides.each(function() {
            var $slide = $(this);

            if ($slide.find('.ml-metaslider-link, .ml-video-overlay').length > 0) return;

            var dataAttributes = null;

            if ($slide.hasClass('ms-youtube')) {
                dataAttributes = getYouTubeOverlayData($slide);
            }
            else if ($slide.hasClass('ms-vimeo')) {
                dataAttributes = getVimeoOverlayData($slide);
            }
            else if ($slide.hasClass('ms-external-video')) {
                dataAttributes = getExternalVideoOverlayData($slide);
            }
            else if ($slide.hasClass('ms-local-video')) {
                dataAttributes = getLocalVideoOverlayData($slide);
            }
            else if ($slide.hasClass('ms-postfeed')) {
                dataAttributes = getPostFeedOverlayData($slide);
            }
            else if ($slide.hasClass('ms-layer')) {
                dataAttributes = getLayerOverlayData($slide);
            }
            else if ($slide.hasClass('ms-custom-html')) {
                dataAttributes = getCustomHtmlOverlayData($slide);
            }
            else {
                dataAttributes = getImageOverlayData($slide);
            }

            if (dataAttributes) {
                if (dataAttributes.overlay) {
                    var overlayClass = 'ml-video-overlay';
                    var contentType = 'video';
                    if ($slide.hasClass('ms-image')) {
                        overlayClass = 'ml-image-overlay';
                        contentType = 'image';
                    }
                    var $overlay = $('<a href="#" class="' + overlayClass + '"></a>');
                    $overlay.attr(dataAttributes.attrs);

                    var $img = $slide.find('img').first();
                    var altText = $img.length > 0 ? ($img.attr('alt') || '') : '';
                    addOverlayAccessibility($overlay, contentType, altText);

                    $slide.css('position', 'relative').prepend($overlay);
                } else {
                    var $link = $slide.find('a').first();
                    if ($link.length > 0) {
                        $link.attr(dataAttributes.attrs).addClass('ml-metaslider-link');
                    }
                }
                linksAdded++;
            }
        });

        if (linksAdded > 0) {
            var settings = getLightboxSettings(linksAdded > 1);
            settings.selector = '.ml-metaslider-link, .ml-video-overlay, .ml-image-overlay';

            if (!resolveSliderCaptions(sliderId)) {
                settings.subHtml = '';
                settings.getCaptionFromTitleOrAlt = false;
                $slider.find('.ml-metaslider-link, .ml-video-overlay, .ml-image-overlay').removeAttr('data-sub-html');
            }

            settings.controls = resolveSliderNavigation(sliderId);

            try {
                lightGallery($slider[0], settings);
                $slider.addClass('lg-initialized');
            } catch (error) {
                console.error('MetaSlider Lightbox: Error initializing direct-click mode:', error);
            }
        }
    }


    /**
     * Check if gallery is already processed
     */
    function isGalleryAlreadyProcessed($gallery) {
        return $gallery.hasClass(CONSTANTS.CLASSES.ML_LIGHTBOX_ENABLED) ||
               $gallery.hasClass(CONSTANTS.CLASSES.LG_INITIALIZED);
    }

    /**
     * Extract video ID using various fallback methods
     */
    function extractVideoId($slide, handler) {
        var $element = $slide.find(handler.selector);
        if ($element.length === 0) return null;

        var id = $element.attr(handler.idAttr);

        if (!id && handler.fallbackSelectors) {
            for (var i = 0; i < handler.fallbackSelectors.length; i++) {
                var fallbackSelector = handler.fallbackSelectors[i];
                var $fallback = $slide.find(fallbackSelector);

                if (fallbackSelector.startsWith('a[href*=')) {
                    var url = $fallback.attr('href');
                    if (url) {
                        var match = url.match(/vimeo\.com\/(\d+)/);
                        if (match) {
                            id = match[1];
                            break;
                        }
                    }
                } else {
                    id = $fallback.attr(handler.idAttr);
                    if (id) break;
                }
            }
        }

        return id;
    }

    /**
     * Unified video button creation function
     */
    function createVideoButton($slide, videoType) {
        var handler = CONSTANTS.VIDEO_HANDLERS[videoType];
        if (!handler) return null;

        var videoData = null;

        if (videoType === 'youtube' || videoType === 'vimeo') {
            var videoId = extractVideoId($slide, handler);
            if (!videoId) return null;

            videoData = {
                url: handler.urlTemplate(videoId, videoType === 'vimeo' ? getVimeoSlideHash($slide) : ''),
                // A Vimeo slide carries its own image, which also works for unlisted videos.
                thumb: (videoType === 'vimeo' && $slide.attr('data-ml-thumb')) || handler.thumbTemplate(videoId)
            };
        } else if (videoType === 'externalVideo' || videoType === 'localVideo') {
            var $element = $slide.find(handler.selector);
            if ($element.length === 0) return null;

            var dataSources = $element.attr(handler.sourcesAttr);
            var videoSources = [];
            var videoUrl = null;

            if (dataSources) {
                try {
                    var sources = JSON.parse(dataSources);
                    if (sources && sources.length > 0) {
                        videoUrl = sources[0].src;
                        videoSources = sources.map(function (source) {
                            return {
                                'src': source.src,
                                'type': source.type || getVideoType(source.src)
                            };
                        });
                    }
                } catch (e) {
                    console.error('MetaSlider Lightbox: Error parsing video sources', e);
                    return null;
                }
            }

            if (!videoUrl || videoSources.length === 0) return null;

            videoData = {
                url: '',
                thumb: $element.attr(handler.posterAttr) || getPlaceholderThumb(),
                videoData: {
                    'source': videoSources,
                    'attributes': {
                        'preload': false,
                        'controls': true
                    }
                }
            };
        }

        if (!videoData) return null;

        var diagnosticClass = 'ml-button-metaslider ml-button-metaslider-' + videoType.toLowerCase().replace(/([A-Z])/g, '-$1').replace(/^-/, '');
        var buttonText = getButtonText();
        var $button = $('<a class="' + CONSTANTS.CLASSES.ML_LIGHTBOX_BUTTON + ' ' + diagnosticClass + '" href="#">' + buttonText + '</a>');

        var baseAttrs = {
            'role': 'button',
            'aria-label': buttonText + ' - ' + videoType + ' video',
            'tabindex': '0'
        };

        if (videoData.videoData) {
            $button.attr($.extend({}, baseAttrs, {
                'data-src': '',
                'data-video': JSON.stringify(videoData.videoData),
                'data-thumb': videoData.thumb
            }));
        } else {
            if (!videoData.url) return null;
            $button.attr($.extend({}, baseAttrs, {
                'data-src': videoData.url,
                'data-thumb': videoData.thumb
            }));
        }

        return $button;
    }

    /**
     * Create lightbox button for regular image slides
     */
    function createImageButton($slide) {
        var $img = $slide.find('img').first();

        if ($img.length === 0) return null;

        var imgSrc = getImageSrc($img);
        var fullSizeUrl = removeWordPressSizeSuffix(imgSrc);

        var altText = $img.attr('alt') || 'image';
        var buttonText = getButtonText();

        var $button = $('<a class="ml-lightbox-button ml-button-metaslider ml-button-metaslider-image" href="#">' + buttonText + '</a>');

        $button.attr({
            'data-src': fullSizeUrl,
            'data-thumb': imgSrc,
            'role': 'button',
            'aria-label': buttonText + ' - ' + altText,
            'tabindex': '0'
        });

        var caption = extractCaption($slide);
        if (caption) {
            $button.attr('data-sub-html', caption);
        }

        return $button;
    }

    /**
     * Create lightbox button for YouTube slides
     */
    function createYouTubeButton($slide) {
        return createVideoButton($slide, 'youtube');
    }

    /**
     * Create lightbox button for Vimeo slides
     */
    function createVimeoButton($slide) {
        return createVideoButton($slide, 'vimeo');
    }

    /**
     * Create lightbox button for external video slides
     */
    function createExternalVideoButton($slide) {
        return createVideoButton($slide, 'externalVideo');
    }

    /**
     * Create lightbox button for local video slides
     */
    function createLocalVideoButton($slide) {
        return createVideoButton($slide, 'localVideo');
    }

    /**
     * Helper function to get video type from URL
     */
    function getVideoType(url) {
        if (url.includes('.mp4')) return 'video/mp4';
        if (url.includes('.webm')) return 'video/webm';
        if (url.includes('.ogg')) return 'video/ogg';
        return 'video/mp4';
    }

    /**
     * Helper function to get placeholder thumbnail
     */
    function getPlaceholderThumb() {
        return 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAwIiBoZWlnaHQ9IjMwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZGRkIi8+PHRleHQgeD0iNTAlIiB5PSI1MCUiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIxOCIgZmlsbD0iIzk5OSIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZHk9Ii4zZW0iPjQwMHgzMDA8L3RleHQ+PC9zdmc+';
    }

    /**
     * Create lightbox button for PostFeed slides
     */
    function createPostFeedButton($slide) {
        var $img = $slide.find('img').first();
        if ($img.length === 0) return null;

        var imgSrc = removeWordPressSizeSuffix(getImageSrc($img));
        var $button = $('<a class="ml-lightbox-button ml-button-metaslider ml-button-metaslider-postfeed" href="#">' + getButtonText() + '</a>');

        $button.attr({
            'data-src': imgSrc,
            'data-thumb': imgSrc
        });

        var caption = extractCaption($slide);
        if (caption) {
            $button.attr('data-sub-html', caption);
        }

        return $button;
    }

    /**
     * Get overlay data for PostFeed slides in direct-click mode
     */
    function getPostFeedOverlayData($slide) {
        var $img = $slide.find('img').first();
        if ($img.length === 0) return null;

        var imgSrc = removeWordPressSizeSuffix(getImageSrc($img));

        var attrs = {
            'data-src': imgSrc,
            'data-thumb': imgSrc
        };

        var caption = extractCaption($slide);
        if (caption) {
            attrs['data-sub-html'] = caption;
        }

        return {
            overlay: false,
            attrs: attrs
        };
    }

    /**
     * Create lightbox button for Layer slides using iframe data URI approach
     */
    function createLayerButton($slide) {
        var slideContent = $slide.html();
        if (!slideContent || !slideContent.trim()) return null;

        var scaledSlideContent = slideContent.replace(/<div class="layer"[^>]*style="([^"]*)"[^>]*>/g, function(match, styleAttr) {
            var scaledStyle = styleAttr.replace(/(top|left|right|bottom):\s*(\d+(?:\.\d+)?)(px|%)/g, function(cssMatch, property, value, unit) {
                var numValue = parseFloat(value);
                var scaledValue = Math.round(numValue * 2);
                return property + ': ' + scaledValue + unit;
            });
            return match.replace(styleAttr, scaledStyle);
        });

        var $tempDiv = $('<div>').html(slideContent);
        var animationClasses = [];

        $tempDiv.find('[class*="animated"], [class*="animation_"], [data-animation]').each(function() {
            var $elem = $(this);
            var classes = $elem.attr('class') || '';
            var animationType = $elem.attr('data-animation') || '';

            if (classes) {
                animationClasses = animationClasses.concat(classes.split(' ').filter(function(cls) {
                    return cls.match(/animated|fadeIn|pulse|bounce|slide|animation_/i);
                }));
            }

            if (animationType) {
                animationClasses.push(animationType);
            }
        });

        var uniqueAnimationClasses = animationClasses.filter(function(value, index, self) {
            return self.indexOf(value) === index;
        }).join(' ');

        var scaleCSS = `
            .layer-slide-content {
                position: relative !important;
                display: inline-block !important;
            }
            .layer-slide-content .msDefaultImage {
                display: block !important;
                width: 1400px !important;
                height: 600px !important;
                max-width: 80% !important;
                margin: 0 auto !important;
                object-fit: cover !important;
            }
            .layer-slide-content .msHtmlOverlay {
                position: absolute !important;
                top: 0 !important;
                left: 50% !important;
                width: 80% !important;
                height: 100% !important;
                transform: translateX(-50%) !important;
            }
            .layer-slide-content .msHtmlOverlay .content {
                font-size: 1.8em !important;
                line-height: 1.2 !important;
            }
        `;

        var htmlContent = '<div style="display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 20px; box-sizing: border-box; background: #000;"><div class="layer-slide-content ' + uniqueAnimationClasses + '" style="position: relative; display: inline-block; max-width: 100%; max-height: 100vh;">' + scaledSlideContent + '</div></div>';
        var dataUri = 'data:text/html;charset=utf-8,' + encodeURIComponent('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Layer Content</title><style>body{margin:0;padding:0;background:#000;} ' + scaleCSS + '</style><link rel="stylesheet" href="' + window.location.origin + '/wp-content/plugins/metaslider/assets/animate/animate.css" type="text/css" /></head><body>' + htmlContent + '</body></html>');

        var $button = $('<a class="ml-lightbox-button ml-button-metaslider ml-button-metaslider-layer" href="#">' + getButtonText() + '</a>');

        $button.attr({
            'data-src': dataUri,
            'data-thumb': getPlaceholderThumb(),
            'data-iframe': 'true',
            'data-width': '800',
            'data-height': '600'
        });

        return $button;
    }

    /**
     * Get overlay data for Layer slides in direct-click mode using iframe data URI approach
     */
    function getLayerOverlayData($slide) {
        var slideContent = $slide.html();
        if (!slideContent || !slideContent.trim()) return null;

        var scaledSlideContent = slideContent.replace(/<div class="layer"[^>]*style="([^"]*)"[^>]*>/g, function(match, styleAttr) {
            var scaledStyle = styleAttr.replace(/(top|left|right|bottom):\s*(\d+(?:\.\d+)?)(px|%)/g, function(cssMatch, property, value, unit) {
                var numValue = parseFloat(value);
                var scaledValue = Math.round(numValue * 2);
                return property + ': ' + scaledValue + unit;
            });
            return match.replace(styleAttr, scaledStyle);
        });

        var $tempDiv = $('<div>').html(slideContent);
        var animationClasses = [];

        $tempDiv.find('[class*="animated"], [class*="animation_"], [data-animation]').each(function() {
            var $elem = $(this);
            var classes = $elem.attr('class') || '';
            var animationType = $elem.attr('data-animation') || '';

            if (classes) {
                animationClasses = animationClasses.concat(classes.split(' ').filter(function(cls) {
                    return cls.match(/animated|fadeIn|pulse|bounce|slide|animation_/i);
                }));
            }

            if (animationType) {
                animationClasses.push(animationType);
            }
        });

        var uniqueAnimationClasses = animationClasses.filter(function(value, index, self) {
            return self.indexOf(value) === index;
        }).join(' ');

        var scaleCSS = `
            .layer-slide-content {
                position: relative !important;
                display: inline-block !important;
            }
            .layer-slide-content .msDefaultImage {
                display: block !important;
                width: 1400px !important;
                height: 600px !important;
                max-width: 80% !important;
                margin: 0 auto !important;
                object-fit: cover !important;
            }
            .layer-slide-content .msHtmlOverlay {
                position: absolute !important;
                top: 0 !important;
                left: 50% !important;
                width: 80% !important;
                height: 100% !important;
                transform: translateX(-50%) !important;
            }
            .layer-slide-content .msHtmlOverlay .content {
                font-size: 1.8em !important;
                line-height: 1.2 !important;
            }
        `;

        var htmlContent = '<div style="display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 20px; box-sizing: border-box; background: #000;"><div class="layer-slide-content ' + uniqueAnimationClasses + '" style="position: relative; display: inline-block; max-width: 100%; max-height: 100vh;">' + scaledSlideContent + '</div></div>';
        var dataUri = 'data:text/html;charset=utf-8,' + encodeURIComponent('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Layer Content</title><style>body{margin:0;padding:0;background:#000;} ' + scaleCSS + '</style><link rel="stylesheet" href="' + window.location.origin + '/wp-content/plugins/metaslider/assets/animate/animate.css" type="text/css" /></head><body>' + htmlContent + '</body></html>');

        var attrs = {
            'data-src': dataUri,
            'data-thumb': getPlaceholderThumb(),
            'data-iframe': 'true',
            'data-width': '800',
            'data-height': '600'
        };

        var caption = extractCaption($slide);
        if (caption) {
            attrs['data-sub-html'] = caption;
        }

        return {
            overlay: true,
            attrs: attrs
        };
    }

    /**
     * HTML escape function for safe caption display
     */

    /**
     * Check if captions should be shown based on settings
     */
    function shouldShowCaptions() {
        if (typeof mlLightboxSettings !== 'undefined' &&
            mlLightboxSettings.metaslider_options &&
            typeof mlLightboxSettings.metaslider_options.show_captions !== 'undefined') {
            var showCaptions = mlLightboxSettings.metaslider_options.show_captions;
            return showCaptions === true || showCaptions === 1 || showCaptions === '1';
        }
        return true;
    }

    /**
     * Extract caption from various sources for an image or container
     */
    function extractCaption($element) {
        // PHP sets data-sub-html on the slide's <a> for the built-in lightbox.
        // Read this before the shouldShowCaptions() guard so it is available when
        // global captions are off but a per-slider override enables them.
        // resolveSliderCaptions() is the final authority on removal.
        var $childLink = $element.find('a').first();
        var childCaption = $childLink.length ? sanitizeCaptionHtml($childLink.attr('data-sub-html') || '') : '';

        if (!shouldShowCaptions()) {
            return childCaption;
        }

        var caption = '';
        var $img = $element.is('img') ? $element : $element.find('img').first();

        var $figcaption = $element.closest('figure').find('figcaption');
        if ($figcaption.length > 0) {
            caption = sanitizeCaptionHtml($figcaption.html());
        }

        if (!caption) {
            var $captionWrap = $element.find('.caption-wrap .caption');
            if ($captionWrap.length === 0) {
                $captionWrap = $element.closest('li').find('.caption-wrap .caption');
            }
            if ($captionWrap.length === 0) {
                $captionWrap = $element.closest('.slide').find('.caption-wrap .caption');
            }
            if ($captionWrap.length > 0) {
                caption = sanitizeCaptionHtml($captionWrap.html());
            }
        }

        if (!caption && $img.length > 0) {
            caption = escapeHtml($img.attr('alt') || $img.attr('title') || '');
        }

        if (!caption) {
            caption = sanitizeCaptionHtml($element.attr('data-sub-html') || '');
        }

        if (!caption) {
            caption = childCaption;
        }

        return caption.trim();
    }


    /**
     * Get overlay data for regular images in direct-click mode
     */
    function getImageOverlayData($slide) {
        var $img = $slide.find('img').first();

        if ($img.length === 0) return null;
        if (slideHasCustomLink($slide)) return null;

        var imgSrc = getImageSrc($img);
        var fullSizeUrl = removeWordPressSizeSuffix(imgSrc);
        var needsOverlay = (getSlideImageLink($slide).length === 0);

        var attrs = {
            'data-src': fullSizeUrl,
            'data-thumb': imgSrc
        };

        var caption = extractCaption($slide);
        if (caption) {
            attrs['data-sub-html'] = caption;
        }

        return {
            overlay: needsOverlay,
            attrs: attrs
        };
    }

    /**
     * Get overlay data for YouTube videos in direct-click mode
     */
    function getYouTubeOverlayData($slide) {
        var $youtubeDiv = $slide.find('div.youtube[data-id]');
        if ($youtubeDiv.length === 0) return null;

        var youtubeId = $youtubeDiv.attr('data-id');
        if (!youtubeId) return null;

        var youtubeUrl = 'https://www.youtube.com/watch?v=' + youtubeId;
        var thumbUrl = 'https://img.youtube.com/vi/' + youtubeId + '/maxresdefault.jpg';

        var attrs = {
            'data-src': youtubeUrl,
            'data-thumb': thumbUrl
        };

        var caption = extractCaption($slide);
        if (caption) {
            attrs['data-sub-html'] = caption;
        }

        return {
            overlay: true,
            attrs: attrs
        };
    }

    /**
     * Get overlay data for Vimeo videos in direct-click mode
     */
    function getVimeoOverlayData($slide) {
        var $vimeoDiv = $slide.find('div.vimeo[data-id]');
        if ($vimeoDiv.length === 0) return null;

        var vimeoId = $vimeoDiv.attr('data-id');

        if (!vimeoId) {
            vimeoId = $vimeoDiv.attr('data-slide-id');
        }
        if (!vimeoId) {
            var $existingLink = $slide.find('a[href*="vimeo.com"]').first();
            if ($existingLink.length > 0) {
                var vimeoUrl = $existingLink.attr('href');
                var vimeoMatch = vimeoUrl.match(/vimeo\.com\/(\d+)/);
                if (vimeoMatch) {
                    vimeoId = vimeoMatch[1];
                }
            }
        }

        if (!vimeoId) return null;

        var vimeoUrl = getVimeoWatchUrl(vimeoId, getVimeoSlideHash($slide));
        var vimeoPoster = $slide.attr('data-ml-thumb') || 'https://vumbnail.com/' + vimeoId + '.jpg';

        var attrs = {
            'data-src': vimeoUrl,
            'data-thumb': vimeoPoster
        };

        var caption = extractCaption($slide);
        if (caption) {
            attrs['data-sub-html'] = caption;
        }

        return {
            overlay: true,
            attrs: attrs
        };
    }

    /**
     * Get overlay data for external videos in direct-click mode
     */
    function getExternalVideoOverlayData($slide) {
        var $videoDiv = $slide.find('div.external-video');
        if ($videoDiv.length === 0) return null;

        var dataSources = $videoDiv.attr('data-sources');
        var videoSources = [];
        var videoUrl = null;

        if (dataSources) {
            try {
                var sources = JSON.parse(dataSources);
                if (sources && sources.length > 0) {
                    videoUrl = sources[0].src;
                    videoSources = sources.map(function (source) {
                        return {
                            'src': source.src,
                            'type': source.type || getVideoType(source.src)
                        };
                    });
                }
            } catch (e) {
                console.error('MetaSlider Lightbox: Error parsing video sources', e);
                return null;
            }
        }

        if (!videoUrl || videoSources.length === 0) return null;

        var posterUrl = $videoDiv.attr('data-poster') || getPlaceholderThumb();
        var videoData = {
            'source': videoSources,
            'attributes': {
                'preload': false,
                'controls': true
            }
        };

        var attrs = {
            'data-src': '',
            'data-video': JSON.stringify(videoData),
            'data-thumb': posterUrl
        };

        var caption = extractCaption($slide);
        if (caption) {
            attrs['data-sub-html'] = caption;
        }

        return {
            overlay: true,
            attrs: attrs
        };
    }

    /**
     * Get overlay data for local videos in direct-click mode
     */
    function getLocalVideoOverlayData($slide) {
        var $videoDiv = $slide.find('div.local-video');
        if ($videoDiv.length === 0) return null;

        var dataSources = $videoDiv.attr('data-sources');
        var videoSources = [];
        var videoUrl = null;

        if (dataSources) {
            try {
                var sources = JSON.parse(dataSources);
                if (sources && sources.length > 0) {
                    videoUrl = sources[0].src;
                    videoSources = sources.map(function (source) {
                        return {
                            'src': source.src,
                            'type': source.type || getVideoType(source.src)
                        };
                    });
                }
            } catch (e) {
                console.error('MetaSlider Lightbox: Error parsing video sources', e);
                return null;
            }
        }

        if (!videoUrl || videoSources.length === 0) return null;

        var posterUrl = $videoDiv.attr('data-poster') || getPlaceholderThumb();
        var videoData = {
            'source': videoSources,
            'attributes': {
                'preload': false,
                'controls': true
            }
        };

        var attrs = {
            'data-src': '',
            'data-video': JSON.stringify(videoData),
            'data-thumb': posterUrl
        };

        var caption = extractCaption($slide);
        if (caption) {
            attrs['data-sub-html'] = caption;
        }

        return {
            overlay: true,
            attrs: attrs
        };
    }

    /**
     * Create lightbox button for Custom HTML slides using iframe data URI approach (similar to Layer slides)
     */
    function createCustomHtmlButton($slide) {
        var slideContent = $slide.html();
        if (!slideContent || !slideContent.trim()) return null;

        var responsiveCSS = `
            .custom-html-content {
                width: 100% !important;
                max-width: 100% !important;
                height: 100vh !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                padding: 20px !important;
                box-sizing: border-box !important;
                background: #000 !important;
                color: white !important;
                font-family: Arial, sans-serif !important;
                overflow: auto !important;
            }
            .custom-html-content > div {
                max-width: 100% !important;
                max-height: 100% !important;
            }
            @media (max-width: 768px) {
                .custom-html-content {
                    padding: 10px !important;
                }
            }
        `;

        var htmlContent = '<div class="custom-html-content">' + slideContent + '</div>';
        var dataUri = 'data:text/html;charset=utf-8,' + encodeURIComponent('<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Custom HTML</title><style>body{margin:0;padding:0;} ' + responsiveCSS + '</style></head><body>' + htmlContent + '</body></html>');

        var $button = $('<a class="ml-lightbox-button ml-button-metaslider ml-button-metaslider-custom-html" href="#">' + getButtonText() + '</a>');

        $button.attr({
            'data-src': dataUri,
            'data-thumb': getPlaceholderThumb(),
            'data-iframe': 'true',
            'data-width': '90%',
            'data-height': '90%'
        });

        return $button;
    }

    /**
     * Get overlay data for Custom HTML slides in direct-click mode using iframe data URI approach
     */
    function getCustomHtmlOverlayData($slide) {
        var slideContent = $slide.html();
        if (!slideContent || !slideContent.trim()) return null;

        var responsiveCSS = `
            .custom-html-content {
                width: 100% !important;
                max-width: 100% !important;
                height: 100vh !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                padding: 20px !important;
                box-sizing: border-box !important;
                background: #000 !important;
                color: white !important;
                font-family: Arial, sans-serif !important;
                overflow: auto !important;
            }
            .custom-html-content > div {
                max-width: 100% !important;
                max-height: 100% !important;
            }
            @media (max-width: 768px) {
                .custom-html-content {
                    padding: 10px !important;
                }
            }
        `;

        var htmlContent = '<div class="custom-html-content">' + slideContent + '</div>';
        var dataUri = 'data:text/html;charset=utf-8,' + encodeURIComponent('<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Custom HTML</title><style>body{margin:0;padding:0;} ' + responsiveCSS + '</style></head><body>' + htmlContent + '</body></html>');

        var attrs = {
            'data-src': dataUri,
            'data-thumb': getPlaceholderThumb(),
            'data-iframe': 'true',
            'data-width': '90%',
            'data-height': '90%'
        };

        var caption = extractCaption($slide);
        if (caption) {
            attrs['data-sub-html'] = caption;
        }

        return {
            overlay: true,
            attrs: attrs
        };
    }

    /**
     * Initialize "Enlarge on Click" gallery - similar to initPlainImageGallery but for button-based galleries
     */
    function initEnlargeOnClickGallery($gallery, useButtonMode) {
        var $wpContainers = $gallery.find('.wp-lightbox-container').has('button[data-wp-on], button.lightbox-trigger');

        if ($wpContainers.length <= 1) return;

        if (useButtonMode) {
            $wpContainers.each(function() {
                var $container = $(this);
                var $img = $container.find('img').first();
                var $wpButton = $container.find('button[data-wp-on], button.lightbox-trigger, button[data-wp-interactive]');

                if ($img.length && $wpButton.length) {
                    var imgSrc = getImageSrc($img);
                    if (!imgSrc) return;

                    var fullUrl = removeWordPressSizeSuffix(imgSrc);

                    $container.attr({
                        'data-src': fullUrl,
                        'data-thumb': imgSrc
                    });

                    var caption = extractCaption($img);
                    if (caption) {
                        $container.attr('data-sub-html', caption);
                    }

                    var $button = $('<a href="#" class="ml-lightbox-button ml-button-wordpress ml-button-wordpress-enlarge-override" data-src="' + fullUrl + '" data-thumb="' + imgSrc + '">' + getButtonText() + '</a>');
                    if (caption) {
                        $button.attr('data-sub-html', caption);
                    }

                    $wpButton.remove();
                    $container.css('position', 'relative').append($button);
                }
            });

            var gallerySettings = getLightboxSettings(true);
            gallerySettings.selector = '.ml-lightbox-button';

        } else {
            $wpContainers.each(function() {
                var $container = $(this);
                var $img = $container.find('img').first();
                var $wpButton = $container.find('button[data-wp-on], button.lightbox-trigger, button[data-wp-interactive]');

                if ($img.length && $wpButton.length) {
                    var imgSrc = getImageSrc($img);
                    if (!imgSrc) return;

                    var fullUrl = removeWordPressSizeSuffix(imgSrc);

                    var $wrapper = $('<a href="#" data-src="' + fullUrl + '" data-thumb="' + imgSrc + '"></a>');

                    var caption = extractCaption($img);
                    if (caption) {
                        $wrapper.attr('data-sub-html', caption);
                    }

                    $img.wrap($wrapper);
                    $wpButton.remove();
                }
            });

            var gallerySettings = getLightboxSettings(true);
            gallerySettings.selector = 'a[data-src]';
        }

        try {
            var instance = lightGallery($gallery[0], gallerySettings);
            $gallery.addClass('lg-initialized');
        } catch (error) {
            console.error('MetaSlider Lightbox: Error initializing Enlarge on Click gallery:', error);
        }
    }

    /**
     * Initialize "Link to Media File" gallery when manual override is enabled - similar to automatic processing but runs independently
     */
    function initLinkToMediaManualGallery($gallery, useButtonMode) {
        var $mediaLinks = $gallery.find('a[href*=".jpg"], a[href*=".jpeg"], a[href*=".png"], a[href*=".gif"], a[href*=".webp"]').filter(function() {
            return $(this).find('img').length > 0;
        });

        if ($mediaLinks.length <= 1) return;

        if (useButtonMode) {
            $mediaLinks.each(function() {
                var $link = $(this);
                var href = $link.attr('href');
                var $img = $link.find('img').first();
                var imgSrc = getImageSrc($img);

                if (!href || !imgSrc) return;

                var $container = $link.closest('.wp-block-image');
                if ($container.length === 0) {
                    $container = $link.parent();
                }

                $container.attr({
                    'data-src': href,
                    'data-thumb': imgSrc
                });

                var caption = extractCaption($img);
                if (caption) {
                    $container.attr('data-sub-html', caption);
                }

                var $button = $('<a href="#" class="ml-lightbox-button ml-button-wordpress ml-button-wordpress-link-to-media" data-src="' + href + '" data-thumb="' + imgSrc + '">' + getButtonText() + '</a>');
                if (caption) {
                    $button.attr('data-sub-html', caption);
                }

                $container.css('position', 'relative').append($button);
            });

            var gallerySettings = getLightboxSettings(true);
            gallerySettings.selector = '.ml-lightbox-button';

        } else {
            $mediaLinks.each(function() {
                var $link = $(this);
                var href = $link.attr('href');
                var $img = $link.find('img').first();
                var imgSrc = getImageSrc($img);

                if (!href || !imgSrc) return;

                $link.attr({
                    'data-src': href,
                    'data-thumb': imgSrc
                });

                var caption = extractCaption($img);
                if (caption) {
                    $link.attr('data-sub-html', caption);
                }
            });

            var gallerySettings = getLightboxSettings(true);
            gallerySettings.selector = 'a[data-src]';
        }

        try {
            var instance = lightGallery($gallery[0], gallerySettings);
            $gallery.addClass('lg-initialized');
        } catch (error) {
            console.error('MetaSlider Lightbox: Error initializing Link to Media File manual gallery:', error);
        }
    }

    function initWooCommerceGallery() {
        var $gallery = $('.woocommerce-product-gallery');

        if ($gallery.length === 0) {
            return;
        }

        var useButtonMode = false;
        if (typeof mlLightboxSettings !== 'undefined' && mlLightboxSettings.metaslider_options) {
            useButtonMode = mlLightboxSettings.metaslider_options.show_lightbox_button !== false;
        }

        var $images = $gallery.find('.woocommerce-product-gallery__image');

        if ($images.length === 0) {
            return;
        }

        if (!useButtonMode) {
            $gallery.off('.wc-product-gallery-zoom');
            $gallery.find('img').off('.wc-product-gallery-zoom');
            $gallery.find('a').off('.wc-product-gallery-zoom');

            $images.each(function() {
                var $imageWrapper = $(this);
                var $img = $imageWrapper.find('img').first();
                var $link = $imageWrapper.find('a').first();

                $img.css('pointer-events', 'none');
                $link.css('cursor', 'pointer');
            });

            $gallery.find('.zoomImg').remove();

            $images.find('a.ml-woo-product-image').each(function() {
                var $link = $(this);
                if ($link.hasClass('lg-initialized')) {
                    var lgInstance = $link.data('lightGallery');
                    if (lgInstance) {
                        lgInstance.destroy(true);
                    }
                    $link.removeClass('lg-initialized').removeAttr('data-lg-id');
                }
            });
        }

        if ($gallery.hasClass('lg-initialized')) {
            var galleryInstance = $gallery.data('lightGallery');
            if (galleryInstance) {
                galleryInstance.destroy(true);
            }
            $gallery.removeClass('lg-initialized');
        }

        $images.each(function() {
            var $imageWrapper = $(this);
            var $img = $imageWrapper.find('img').first();
            var $link = $imageWrapper.find('a').first();

            if ($imageWrapper.find('.ml-lightbox-button').length > 0 && useButtonMode) {
                return;
            }

            if (useButtonMode) {
                var fullUrl = $img.attr('data-full-url');
                var thumbUrl = $img.attr('data-thumb-url');

                if (!fullUrl || !thumbUrl) {
                    return;
                }

                var $button = $('<a href="#" class="ml-lightbox-button ml-button-woo">' + getButtonText() + '</a>');
                $button.attr({
                    'data-src': fullUrl,
                    'data-thumb': thumbUrl
                });

                $imageWrapper.css('position', 'relative').append($button);
            }
        });

        var gallerySettings = getLightboxSettings(true);

        if (useButtonMode) {
            gallerySettings.selector = '.ml-lightbox-button';
        } else {
            gallerySettings.selector = '.ml-woo-product-image';
        }

        gallerySettings.galleryId = 'ml-woo-gallery-' + Date.now();

        try {
            var instance = lightGallery($gallery[0], gallerySettings);
            $gallery.addClass('lg-initialized');

            $gallery.on('found_variation', function(event, variation) {
                if (instance && typeof instance.refresh === 'function') {
                    setTimeout(function() {
                        instance.refresh();
                    }, 100);
                }
            });

            $gallery.on('reset_data', function() {
                if (instance && typeof instance.refresh === 'function') {
                    setTimeout(function() {
                        instance.refresh();
                    }, 100);
                }
            });

        } catch (error) {
            console.error('MetaSlider Lightbox: Error initializing WooCommerce gallery:', error);
        }
    }

    window.mlInitWooCommerceGallery = initWooCommerceGallery;

    // Exposed for unit tests only
    if (typeof module !== 'undefined' && module.exports) {
        window.__mlLightboxTestable = {
            CONSTANTS: CONSTANTS,
            escapeHtml: escapeHtml,
            ensureImageAltAttribute: ensureImageAltAttribute,
            removeConflictingAttributes: removeConflictingAttributes,
            slideHasCustomLink: slideHasCustomLink,
            getImageOverlayData: getImageOverlayData,
            createImageButton: createImageButton,
            isSafeCaptionUrl: isSafeCaptionUrl,
            safeImageHref: safeImageHref,
            sanitizeCaptionHtml: sanitizeCaptionHtml,
            getButtonText: getButtonText,
            addOverlayAccessibility: addOverlayAccessibility,
            addAccessibleNameToLink: addAccessibleNameToLink,
            isInsideMetaSliderContainer: isInsideMetaSliderContainer,
            announceToScreenReader: announceToScreenReader,
            ensureAccessibleNames: ensureAccessibleNames,
            initLightboxes: initLightboxes,
            handleSingleElement: handleSingleElement,
            handleSingleElementWithButton: handleSingleElementWithButton,
            initLightboxSystems: initLightboxSystems,
            getLightboxSettings: getLightboxSettings,
            applyMobileSettings: applyMobileSettings,
            removeWordPressSizeSuffix: removeWordPressSizeSuffix,
            getImageSrc: getImageSrc,
            isVideoUrl: isVideoUrl,
            getVideoUrl: getVideoUrl,
            getVideoThumbnail: getVideoThumbnail,
            getVimeoHash: getVimeoHash,
            getVimeoWatchUrl: getVimeoWatchUrl,
            shouldShowCaptions: shouldShowCaptions,
            resolveSliderSetting: resolveSliderSetting,
            resolveSliderCaptions: resolveSliderCaptions,
            resolveSliderNavigation: resolveSliderNavigation,
            resolveSliderOpenWith: resolveSliderOpenWith,
            resolveSliderButton: resolveSliderButton,
            resolveSliderIcon: resolveSliderIcon,
            extractCaption: extractCaption,
            extractVideoId: extractVideoId,
            createVideoButton: createVideoButton,
            getVideoType: getVideoType,
            getPlaceholderThumb: getPlaceholderThumb,
            getYouTubeOverlayData: getYouTubeOverlayData,
            getVimeoOverlayData: getVimeoOverlayData,
            getExternalVideoOverlayData: getExternalVideoOverlayData,
            getLocalVideoOverlayData: getLocalVideoOverlayData,
            createPostFeedButton: createPostFeedButton,
            getPostFeedOverlayData: getPostFeedOverlayData,
            createLayerButton: createLayerButton,
            getLayerOverlayData: getLayerOverlayData,
            createCustomHtmlButton: createCustomHtmlButton,
            getCustomHtmlOverlayData: getCustomHtmlOverlayData,
            initMetaSlider: initMetaSlider,
            initWooCommerceGallery: initWooCommerceGallery
        };
    }

})(jQuery);
