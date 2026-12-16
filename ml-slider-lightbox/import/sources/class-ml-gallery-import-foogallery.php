<?php
/**
 * Import source: FooGallery.
 *
 * Reads galleries from the `foogallery` CPT. Images are stored as an array of
 * WordPress attachment IDs, so they are reused from the media library.
 *
 * @package MetaSlider\Lightbox
 */

namespace MetaSlider\Lightbox;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

/**
 * Import source: FooGallery.
 *
 * @since 2.40.0
 */
class ML_Gallery_Import_FooGallery extends ML_Gallery_Import_Source {

    const POST_TYPE = 'foogallery';

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function id() {
        return 'foogallery';
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function label() {
        return __( 'FooGallery', 'ml-slider-lightbox' );
    }

    /**
     * FooGallery's attachment-list meta key, honouring its own constant.
     *
     * @since 2.40.0
     */
    private function attachments_meta_key() {
        return defined( 'FOOGALLERY_META_ATTACHMENTS' ) ? FOOGALLERY_META_ATTACHMENTS : 'foogallery_attachments';
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    protected function plugin_files() {
        return array( 'foogallery/foogallery.php' );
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
        $ids    = get_post_meta( absint( $source_id ), $this->attachments_meta_key(), true );
        if ( ! is_array( $ids ) || empty( $ids ) ) {
            return $images;
        }
        foreach ( $ids as $attachment_id ) {
            $attachment_id = (int) $attachment_id;
            if ( ! wp_get_attachment_url( $attachment_id ) ) {
                continue;
            }
            $caption = function_exists( 'wp_get_attachment_caption' ) ? (string) wp_get_attachment_caption( $attachment_id ) : '';
            $alt     = (string) get_post_meta( $attachment_id, '_wp_attachment_image_alt', true );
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
        return array( 'foogallery' );
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function usage_blocks() {
        return array( 'fooplugins/foogallery' );
    }
}
