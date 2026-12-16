/**
 * MetaSlider Gallery - Import from other gallery plugins.
 *
 * Handles the per-gallery "Import" buttons: posts to the ml_gallery_plugin_import
 * AJAX action, reports progress inline and shows a success notice at the top.
 */
(function ($) {
    'use strict';

    if (typeof window.mlGalleryImport === 'undefined') {
        return;
    }

    var cfg  = window.mlGalleryImport;
    var LOGO = 'M127.9,0C57.3,0,0,57.3,0,127.9c0,70.6,57.3,127.9,127.9,127.9c70.6,0,127.9-57.3,127.9-127.9C255.8,57.3,198.5,0,127.9,0z M16.4,177.1l92.5-117.5L124.2,79l-77.3,98.1H16.4z M170.5,177.1l-38.9-49.4l15.5-19.6l54.4,69H170.5z M208.5,177.1L146.9,99 l-61.6,78.2h-31l92.5-117.5l92.5,117.5H208.5z';

    // One success notice at the top of the list, scrolled into view so it isn't missed
    function congratulate(title, editUrl) {
        var $area = $('.ml-gallery-import-notices');
        if (! $area.length || ! cfg.strings.success) {
            return;
        }

        var $notice = $('<div>').addClass('notice notice-success ml-gallery-import-success');
        var svgNs   = 'http://www.w3.org/2000/svg';
        var logo    = document.createElementNS(svgNs, 'svg');
        var path    = document.createElementNS(svgNs, 'path');
        logo.setAttribute('viewBox', '0 0 256 256');
        logo.setAttribute('aria-hidden', 'true');
        logo.setAttribute('focusable', 'false');
        logo.setAttribute('class', 'ml-gallery-import-success__logo');
        path.setAttribute('d', LOGO);
        logo.appendChild(path);
        $notice.append(logo);

        // Function replacement so "$" patterns in a title are kept as typed
        var message = cfg.strings.success.replace('%s', function () {
            return String(title || '');
        });
        var $text = $('<p>').text(message + ' ');
        $('<a>')
            .attr('href', editUrl)
            .addClass('ml-gallery-import-success__button')
            .text(cfg.strings.edit_new)
            .append($('<span>').attr('aria-hidden', 'true').addClass('ml-gallery-import-success__arrow'))
            .appendTo($text);
        $notice.append($text);
        $('<button type="button">')
            .addClass('notice-dismiss')
            .append($('<span>').addClass('screen-reader-text').text(cfg.strings.dismiss))
            .on('click', function () {
                $notice.remove();
            })
            .appendTo($notice);

        $area.empty().append($notice);

        var top = $area.offset().top;
        if (top < $(window).scrollTop() || top > $(window).scrollTop() + $(window).height()) {
            $('html, body').animate({ scrollTop: Math.max(0, top - 60) }, 200);
        }
    }

    $(document).on('click', '.ml-gallery-import-btn', function (e) {
        e.preventDefault();

        var $btn    = $(this);
        var $row    = $btn.closest('.ml-gallery-import-row');
        var $status = $row.find('.ml-gallery-import-status');
        // attr() not data(): jQuery turns titles like "0" or "2.50" into numbers
        var title   = $row.attr('data-title');

        if ($btn.prop('disabled') || $row.hasClass('is-imported')) {
            return;
        }
        if (cfg.strings.confirm && ! window.confirm(cfg.strings.confirm)) {
            return;
        }

        $btn.prop('disabled', true);
        $row.removeClass('is-error').addClass('is-importing');
        $status.removeClass('is-error is-done').text(cfg.strings.importing);

        $.post(cfg.ajaxurl, {
            action: 'ml_gallery_plugin_import',
            _wpnonce: cfg.nonce,
            source: $row.attr('data-source'),
            source_id: $row.attr('data-id'),
            title: title
        }).done(function (response) {
            if (response && response.success && response.data) {
                imported(response.data.edit_url);
                congratulate(title, response.data.edit_url);
            } else {
                fail(response && response.data ? response.data.message : cfg.strings.failed);
            }
        }).fail(function (xhr) {
            // Already imported (e.g. from another tab): show it as imported instead of an error
            if (xhr && xhr.status === 409 && xhr.responseJSON && xhr.responseJSON.data && xhr.responseJSON.data.edit_url) {
                imported(xhr.responseJSON.data.edit_url);
                return;
            }
            var msg = cfg.strings.failed;
            if (xhr && xhr.responseJSON && xhr.responseJSON.data && xhr.responseJSON.data.message) {
                msg = xhr.responseJSON.data.message;
            }
            fail(msg);
        });

        function imported(editUrl) {
            $row.removeClass('is-importing is-error').addClass('is-imported');
            $status.removeClass('is-error').addClass('is-done').empty();
            $('<a>')
                .attr('href', editUrl)
                .addClass('ml-gallery-import-editlink')
                .text(cfg.strings.edit)
                .appendTo($status);
            $btn.prop('disabled', true).text(cfg.strings.done);
        }

        function fail(message) {
            $row.removeClass('is-importing').addClass('is-error');
            $status.addClass('is-error').text(message);
            $btn.prop('disabled', false);
        }
    });
}(jQuery));
