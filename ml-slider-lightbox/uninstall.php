<?php
/**
 * Plugin uninstall cleanup: removes settings, opt-in data and transients.
 * Galleries (ml_gallery posts and their meta) are kept.
 *
 * @package MetaSliderGallery
 */

defined( 'ABSPATH' ) || exit;

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
    exit;
}

/**
 * Remove this plugin's options and transients from the current site.
 *
 * @since 2.39.0
 */
function ml_slider_lightbox_uninstall_site() {
    global $wpdb;

    $options = array(
        'metaslider_lightbox_general_options',
        'metaslider_lightbox_content_options',
        'metaslider_lightbox_manual_options',
        'metaslider_lightbox_appearance_options',
        'metaslider_lightbox_migration_done',
        'metaslider_lightbox_icon_color_migration_done',
        'metaslider_lightbox_background_color_migration_done',
        'metaslider_lightbox_enable_on_all_ms_slideshows_migration_done',
        'metaslider_lightbox_plugin_version',
        'metaslider_lightbox_plugin_path',
        'metaslider_lightbox_optin',
        'metaslider_lightbox_optin_email',
        'metaslider_lightbox_optin_email_sent',
        'ml_lightbox_options',
        'mll_ads_first_seen_on',
        'mll_hide_all_ads_until',
    );

    foreach ( $options as $option ) {
        delete_option( $option );
    }

    delete_transient( 'metaslider_lightbox_welcome' );
    delete_transient( 'metaslider_lightbox_activation_redirect' );

    $patterns = array(
        'mll_hide_%_ads_until',
        $wpdb->esc_like( '_transient_metaslider_lightbox_optin_retry_' ) . '%',
        $wpdb->esc_like( '_transient_timeout_metaslider_lightbox_optin_retry_' ) . '%',
    );

    foreach ( $patterns as $pattern ) {
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery -- One-off cleanup of option names that only match by pattern.
        $wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s", $pattern ) );
    }
}

if ( is_multisite() ) {
    foreach ( get_sites( array( 'fields' => 'ids', 'number' => 0 ) ) as $ml_site_id ) {
        switch_to_blog( $ml_site_id );
        ml_slider_lightbox_uninstall_site();
        restore_current_blog();
    }
} else {
    ml_slider_lightbox_uninstall_site();
}

// The opt-in answer is stored as global user meta, shared by every site.
delete_metadata( 'user', 0, 'metaslider_lightbox_optin_status', '', true );
