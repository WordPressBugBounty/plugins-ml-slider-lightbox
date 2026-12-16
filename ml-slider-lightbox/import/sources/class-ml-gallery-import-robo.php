<?php
/**
 * Import source: Robo Gallery.
 *
 * Reads galleries from the `robo_gallery_table` CPT. Images live in the
 * `rsg_galleryImages` meta as an array of attachment IDs, so they are reused
 * from the media library. YouTube galleries are skipped.
 *
 * @package MetaSlider\Lightbox
 */

namespace MetaSlider\Lightbox;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

/**
 * Import source: Robo.
 *
 * @since 2.40.0
 */
class ML_Gallery_Import_Robo extends ML_Gallery_Import_Source {

    const POST_TYPE = 'robo_gallery_table';

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function id() {
        return 'robo';
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function label() {
        return __( 'Robo Gallery', 'ml-slider-lightbox' );
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    protected function plugin_files() {
        return array( 'robo-gallery/robogallery.php' );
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
            // Skip YouTube galleries (no importable images).
            if ( 'youtube' === $this->gallery_type( (int) $row->ID ) ) {
                continue;
            }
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
        $ids    = get_post_meta( absint( $source_id ), 'rsg_galleryImages', true );
        if ( ! is_array( $ids ) || empty( $ids ) ) {
            return $images;
        }
        foreach ( $ids as $attachment_id ) {
            $attachment_id = (int) $attachment_id;
            if ( ! $attachment_id || ! wp_get_attachment_url( $attachment_id ) ) {
                continue;
            }
            $images[] = $this->attachment_image( $attachment_id );
        }
        return $images;
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function get_layout( $source_id ) {
        switch ( $this->gallery_type( absint( $source_id ) ) ) {
            case 'masonry':
            case 'grid':
            case 'mosaic':
            case 'polaroid':
                return 'masonry';
            case 'slider':
                return 'carousel';
            default:
                return 'grid';
        }
    }

    /**
     * Read Robo's gallery "type" meta, tolerant of the key-naming variants.
     *
     * @since 2.40.0
     *
     * @param int $gallery_id Gallery post ID.
     * @return string
     */
    private function gallery_type( $gallery_id ) {
        foreach ( array( 'rsg_gallery_type', 'rsg-gallery-type', 'rsg_galleryType' ) as $key ) {
            $value = get_post_meta( $gallery_id, $key, true );
            if ( '' !== $value && null !== $value ) {
                return (string) $value;
            }
        }
        return '';
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function usage_shortcodes() {
        return array( 'robogallery' );
    }
}
