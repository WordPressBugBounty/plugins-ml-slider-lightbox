/**
 * MetaSlider Lightbox Admin JavaScript
 *
 * Handles the color picker functionality in the admin settings
 */
(function ($) {
    'use strict';

    $(document).ready(function () {
        const { __, sprintf } = wp.i18n;

        if (typeof $.wp !== 'undefined' && typeof $.wp.wpColorPicker !== 'undefined') {
            $('.ml-color-picker').wpColorPicker({
                defaultColor: false,
                hide: true,
                change: function(event, ui) {
                }
            });
            nameColorButtons();
        }

        /**
         * WCAG 4.1.2 / 2.5.3: wpColorPicker's swatch button is named only by its
         * "Select Color" text, which this page hides, so every swatch had no (or
         * the same) accessible name. Name each one after its field.
         */
        function nameColorButtons() {
            $('.ml-color-picker').each(function () {
                var $input = $(this);
                var $btn = $input.closest('.wp-picker-container').find('.wp-color-result');
                if (!$btn.length) {
                    return;
                }
                var $label = this.id ? $('label[for="' + this.id + '"]').first() : $();
                var name = $label.length ? $label.text().trim() : '';
                var $row = $input.closest('tr');
                var group = $row.length ? $row.children('th').first().text().trim() : '';
                if (group && name && group !== name) {
                    name = group + ': ' + name;
                } else if (!name) {
                    name = group;
                }
                if (name) {
                    $btn.attr('aria-label', sprintf(mlLightboxText.color_button, name, mlLightboxText.select_color));
                }
            });
        }

        /**
         * WCAG 1.3.1 / 4.1.2: settings rendered as a heading + description beside a
         * control (and the select2 widgets built from those controls) had no
         * programmatic label. Point each control at its heading and description.
         */
        function labelSettingsFields() {
            $('.ml-settings-field').each(function (i) {
                var $field = $(this);
                var $title = $field.find('.ml-settings-field-title').first();
                if (!$title.length) {
                    return;
                }
                var titleId = $title.attr('id') || 'ml-settings-field-title-' + i;
                $title.attr('id', titleId);

                var $desc = $field.find('.ml-settings-field-description').filter(':visible').first();
                var descId = '';
                if ($desc.length) {
                    descId = $desc.attr('id') || 'ml-settings-field-desc-' + i;
                    $desc.attr('id', descId);
                }

                var $controls = $field.find('.ml-settings-field-control').find('select, textarea')
                    .not('[aria-labelledby]').not('.select2-search__field');
                $controls.each(function () {
                    if (this.id && $('label[for="' + this.id + '"]').length) {
                        return;
                    }
                    $(this).attr('aria-labelledby', titleId);
                    if (descId) {
                        $(this).attr('aria-describedby', descId);
                    }
                });

                $field.find('.select2-selection, .select2-search__field').each(function () {
                    $(this).attr('aria-labelledby', titleId);
                    if (descId) {
                        $(this).attr('aria-describedby', descId);
                    } else {
                        $(this).removeAttr('aria-describedby');
                    }
                });
            });
        }

        if ($('.ml-color-inline').length > 0) {
            setTimeout(initializeTooltips, 100);
        }

        $('input[type="range"]').on('input', function () {
            var $this = $(this);
            var value = $this.val();
            var $output = $this.next('output');
            if ($output.length) {
                $output.text(value);
            }
        });

        function initializeSelect2() {
            if (typeof $.fn.select2 !== 'undefined') {
                var isIncludeMode = $('input[name="metaslider_lightbox_content_options[content_processing_mode]"]:checked').val() === 'include';
                var action = isIncludeMode ? mlLightboxText.include : mlLightboxText.exclude;

                if ($('.ml-select2-pages').hasClass('select2-hidden-accessible')) {
                    $('.ml-select2-pages').select2('destroy');
                }
                if ($('.ml-select2-posts').hasClass('select2-hidden-accessible')) {
                    $('.ml-select2-posts').select2('destroy');
                }
                if ($('.ml-select2-post-types').hasClass('select2-hidden-accessible')) {
                    $('.ml-select2-post-types').select2('destroy');
                }

                $('.ml-select2-pages').select2({
                    placeholder: sprintf( mlLightboxText.select_pages_to, action ),
                    allowClear: true,
                    width: '100%',
                    theme: 'default'
                });

                $('.ml-select2-posts').select2({
                    placeholder: sprintf( mlLightboxText.select_posts_to, action ),
                    allowClear: true,
                    width: '100%',
                    theme: 'default'
                });

                $('.ml-select2-post-types').select2({
                    placeholder: sprintf( mlLightboxText.select_post_types_to, action ),
                    allowClear: true,
                    width: '100%',
                    theme: 'default'
                });

                $('.ml-select2-cpt').each(function() {
                    var $select = $(this);
                    var cptLabel = $select.data('cpt-label') || 'items';

                    if ($select.hasClass('select2-hidden-accessible')) {
                        $select.select2('destroy');
                    }

                    $select.select2({
                        placeholder: sprintf(
                            mlLightboxText.select_cpt_to,
                            cptLabel.toLowerCase(),
                            action
                        ),
                        allowClear: true,
                        width: '100%',
                        theme: 'default'
                    });
                });

                if ($('.ml-select2-manual-post-types').length > 0) {
                    if ($('.ml-select2-manual-post-types').hasClass('select2-hidden-accessible')) {
                        $('.ml-select2-manual-post-types').select2('destroy');
                    }

                    $('.ml-select2-manual-post-types').select2({
                        placeholder: mlLightboxText.select_post_types_to_exclude,
                        allowClear: true,
                        width: '100%',
                        theme: 'default'
                    });
                }
            }
            labelSettingsFields();
        }

        initializeSelect2();

        function updateInclusionLabels() {
            var isIncludeMode = $('input[name="metaslider_lightbox_content_options[content_processing_mode]"]:checked').val() === 'include';
            var prefix = isIncludeMode ? mlLightboxText.include : mlLightboxText.exclude;

            $('.ml-mode-title').each(function() {
                var $title = $(this);
                var noun = $title.data('mode-noun');
                if (noun) {
                    $title.text(prefix + ' ' + noun);
                }
            });

            $('.ml-css-selectors-textarea').closest('.ml-settings-field').find('.ml-settings-field-title').text(mlLightboxText.exclude_by_css_selector);

            $('.ml-mode-description').hide();
            $('#' + (isIncludeMode ? 'include' : 'exclude') + '-description').show();

            $('.ml-filter-description').each(function() {
                var $desc = $(this);
                var excludeText = $desc.data('exclude-text');
                var includeText = $desc.data('include-text');

                if (excludeText && includeText) {
                    $desc.text(isIncludeMode ? includeText : excludeText);
                }
            });

            initializeSelect2();
        }

        if ($('.ml-toggle-button').length > 0) {
            $('.ml-toggle-button').click(function() {
                var mode = $(this).data('mode');
                $(this).find('input[type=radio]').prop('checked', true);

                // Colours come from the stylesheet (.ml-toggle-button / .active),
                // which meets WCAG 1.4.3; inline colours here used to override it.
                $('.ml-toggle-button').removeClass('active').css({ background: '', color: '' });
                $(this).addClass('active');

                updateInclusionLabels();

                if (window.wp && wp.a11y && wp.a11y.speak) {
                    wp.a11y.speak($.trim($('.ml-mode-description:visible').text()));
                }
            });

            // Arrow keys move the native radio selection without a click on the
            // label, so keep the visual state in sync on change as well.
            $('.ml-toggle-button input[type=radio]').on('change', function () {
                $(this).closest('.ml-toggle-button').trigger('click');
            });

            updateInclusionLabels();
        }

        $(document).on('click', '.ml-toggle-switch', function() {
            var targetId = $(this).data('target');
            if (targetId) {
                document.getElementById(targetId).click();
            }
        });

        var $tooltip = null;

        function createTooltip() {
            if (!$tooltip) {
                $tooltip = $('<div class="ml-tooltip"></div>').appendTo('body');
            }
            return $tooltip;
        }

        function showTooltip($element) {
            var tooltipText = $element.attr('data-tooltip');
            if (!tooltipText) return;

            var $tip = createTooltip();
            $tip.text(tooltipText);

            var $button = $element.siblings('.wp-color-result');
            if ($button.length) {
                var offset = $button.offset();
                var buttonWidth = $button.outerWidth();
                var tipWidth = $tip.outerWidth();

                $tip.css({
                    top: offset.top - $tip.outerHeight() - 10,
                    left: offset.left + (buttonWidth / 2) - (tipWidth / 2)
                }).addClass('show');
            }
        }

        function hideTooltip() {
            if ($tooltip) {
                $tooltip.removeClass('show');
            }
        }

        function initializeTooltips() {
            $(document).on('mouseenter', '.ml-color-inline .wp-color-result', function() {
                var $input = $(this).siblings('.ml-has-tooltip');
                if ($input.length) {
                    showTooltip($input);
                }
            });

            $(document).on('mouseleave', '.ml-color-inline .wp-color-result', function() {
                hideTooltip();
            });

            $(document).on('focusin', '.ml-color-inline .wp-color-result', function() {
                var $input = $(this).siblings('.ml-has-tooltip');
                if ($input.length) {
                    showTooltip($input);
                }
            });

            $(document).on('focusout', '.ml-color-inline .wp-color-result', function() {
                hideTooltip();
            });

            $(document).on('keydown', function(e) {
                if ('Escape' === e.key) {
                    hideTooltip();
                }
            });

            $(document).on('click', '.ml-color-inline .wp-color-result', function() {
                hideTooltip();
            });
        }

        if (typeof $.fn.tipsy !== 'undefined') {
            $('.tipsy-tooltip-top').tipsy({live: false, delayIn: 500, html: true, gravity: 's'});
        }

        var triggerRoot = document.querySelector('.ml-trigger-mode');
        if (triggerRoot && window.mlLightboxTrigger) {
            window.mlLightboxTrigger.initTriggerMode(triggerRoot);
        }
    });

})(jQuery);