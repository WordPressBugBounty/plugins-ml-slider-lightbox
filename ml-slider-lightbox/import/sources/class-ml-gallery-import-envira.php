<?php
/**
 * Import source: Envira Gallery.
 *
 * Reads galleries from the `envira` CPT. Images live in the `_eg_gallery_data`
 * meta keyed by attachment ID, so they are reused from the media library.
 *
 * @package MetaSlider\Lightbox
 */

namespace MetaSlider\Lightbox;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

/**
 * Import source: Envira.
 *
 * @since 2.40.0
 */
class ML_Gallery_Import_Envira extends ML_Gallery_Import_Source {

    const POST_TYPE = 'envira';

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function id() {
        return 'envira';
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function label() {
        return __( 'Envira Gallery', 'ml-slider-lightbox' );
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    protected function plugin_files() {
        return array( 'envira-gallery-lite/envira-gallery-lite.php', 'envira-gallery/envira-gallery.php' );
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function is_active() {
        return post_type_exists( self::POST_TYPE );
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function detect() {
        if ( post_type_exists( self::POST_TYPE ) ) {
            return true;
        }
        global $wpdb;
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery
        $count = $wpdb->get_var(
            $wpdb->prepare(
                "SELECT COUNT(*) FROM {$wpdb->posts} WHERE post_type = %s AND post_status = 'publish'",
                self::POST_TYPE
            )
        );
        return ! empty( $count );
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function get_galleries() {
        if ( ! $this->detect() ) {
            return array();
        }
        global $wpdb;
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery
        $rows = $wpdb->get_results(
            $wpdb->prepare(
                "SELECT ID, post_title FROM {$wpdb->posts} WHERE post_type = %s AND post_status = 'publish' ORDER BY ID ASC",
                self::POST_TYPE
            )
        );
        if ( ! is_array( $rows ) ) {
            return array();
        }
        $out = array();
        foreach ( $rows as $row ) {
            $out[] = array(
                'id'    => (int) $row->ID,
                'title' => $this->clean_text( $row->post_title ),
                'count' => $this->importable_count( (int) $row->ID ),
            );
        }
        return $out;
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function get_images( $source_id ) {
        $images = array();
        $data   = get_post_meta( absint( $source_id ), '_eg_gallery_data', true );
        if ( ! is_array( $data ) || empty( $data['gallery'] ) || ! is_array( $data['gallery'] ) ) {
            return $images;
        }
        foreach ( $data['gallery'] as $attachment_id => $image ) {
            $attachment_id = (int) $attachment_id;
            if ( ! wp_get_attachment_url( $attachment_id ) ) {
                continue;
            }
            $image   = (object) $image;
            $caption = isset( $image->caption ) ? $image->caption : '';
            $alt     = isset( $image->alt ) ? $image->alt : '';
            $images[] = $this->attachment_image( $attachment_id, $caption, $alt );
        }
        return $images;
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function usage_shortcodes() {
        return array( 'envira-gallery', 'envira' );
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function usage_blocks() {
        return array( 'envira/gallery', 'envira/envira-gallery' );
    }
}
