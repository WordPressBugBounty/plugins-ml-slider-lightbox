<?php
/**
 * Import source: Modula Gallery.
 *
 * Reads galleries from the `modula-gallery` CPT. Images live in the
 * `modula-images` meta as objects carrying an attachment id, description and
 * alt, so they are reused from the media library.
 *
 * @package MetaSlider\Lightbox
 */

namespace MetaSlider\Lightbox;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

/**
 * Import source: Modula.
 *
 * @since 2.40.0
 */
class ML_Gallery_Import_Modula extends ML_Gallery_Import_Source {

    const POST_TYPE = 'modula-gallery';

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function id() {
        return 'modula';
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function label() {
        return __( 'Modula Gallery', 'ml-slider-lightbox' );
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    protected function plugin_files() {
        return array( 'modula-best-grid-gallery/Modula.php' );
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
        $items  = get_post_meta( absint( $source_id ), 'modula-images', true );
        if ( ! is_array( $items ) || empty( $items ) ) {
            return $images;
        }
        foreach ( $items as $item ) {
            $item          = (object) $item;
            $attachment_id = isset( $item->id ) ? (int) $item->id : 0;
            if ( ! $attachment_id || ! wp_get_attachment_url( $attachment_id ) ) {
                continue;
            }
            $caption = isset( $item->description ) ? $item->description : '';
            $alt     = isset( $item->alt ) ? $item->alt : '';
            $images[] = $this->attachment_image( $attachment_id, $caption, $alt );
        }
        return $images;
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function get_layout( $source_id ) {
        $settings = get_post_meta( absint( $source_id ), 'modula-settings', true );
        $type     = is_array( $settings ) && isset( $settings['type'] ) ? $settings['type'] : '';
        if ( 'grid' === $type || 'custom-grid' === $type ) {
            return 'masonry';
        }
        return 'grid';
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function usage_shortcodes() {
        return array( 'modula', 'modula-gallery' );
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function usage_blocks() {
        return array( 'modula/gallery' );
    }
}
