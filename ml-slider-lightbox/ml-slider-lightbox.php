<?php

/*
 * Plugin Name: MetaSlider Gallery
 * Plugin URI: https://www.metaslider.com
 * Description: MetaSlider Gallery is the image gallery plugin for WordPress. Create a beautiful display for your photos with carousel, masonry, grid, and more views.
 * Version: 2.40.0
 * Requires PHP: 7.0
 * Author: MetaSlider
 * Author URI: https://www.metaslider.com
 * License: GPL-2.0+
 * Copyright: 2020+ MetaSlider
 *
 * Text Domain: ml-slider-lightbox
 * Domain Path: /languages
 */
if (! defined('ABSPATH')) {
    die('No direct access.');
}

// Keep in step with "Requires PHP" above, readme.txt and composer.json (composer check:min-php).
if (version_compare(PHP_VERSION, '7.0', '<')) {
    return;
}

if (! defined('ML_SLIDER_LIGHTBOX_VERSION')) {
    define('ML_SLIDER_LIGHTBOX_VERSION', '2.40.0');
}
if (! defined('ML_SLIDER_LIGHTBOX_PATH')) {
    define('ML_SLIDER_LIGHTBOX_PATH', plugin_dir_path(__FILE__));
}
if (! defined('ML_SLIDER_LIGHTBOX_URL')) {
    define('ML_SLIDER_LIGHTBOX_URL', plugin_dir_url(__FILE__));
}

if (! class_exists('MetaSlider\Lightbox\MetaSliderLightboxPlugin')) {
    require_once plugin_dir_path(__FILE__) . 'class-ml-trigger-control.php';
    require_once plugin_dir_path(__FILE__) . 'class-ml-gallery-image-size.php';
    require_once plugin_dir_path(__FILE__) . 'class-ml-gallery-livid.php';
    require_once plugin_dir_path(__FILE__) . 'class-ml-gallery-items.php';
    require_once plugin_dir_path(__FILE__) . 'class-ml-slider-lightbox.php';
    add_action('plugins_loaded', array(MetaSlider\Lightbox\MetaSliderLightboxPlugin::getInstance(), 'setup'), 10);

    register_activation_hook(__FILE__, 'metaslider_lightbox_activation');
}

/**
 * Plugin activation hook
 * Sets transients to redirect to the gallery list page and show the
 * one-time welcome banner there. The welcome transient is consumed on
 * first render, so the banner appears exactly once.
 */
function metaslider_lightbox_activation()
{
    set_transient('metaslider_lightbox_activation_redirect', true, 30);
    set_transient('metaslider_lightbox_welcome', true, MINUTE_IN_SECONDS);
}
