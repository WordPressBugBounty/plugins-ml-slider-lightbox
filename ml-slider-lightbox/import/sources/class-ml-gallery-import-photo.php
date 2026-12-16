<?php
/**
 * Import source: Photo Gallery by 10Web.
 *
 * Reads galleries from 10Web's custom tables (bwg_gallery / bwg_image). Images
 * are stored under /wp-content/uploads/photo-gallery (not the media library),
 * so they are referenced by URL and sideloaded on import.
 *
 * @package MetaSlider\Lightbox
 */

namespace MetaSlider\Lightbox;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

/**
 * Import source: Photo.
 *
 * @since 2.40.0
 */
class ML_Gallery_Import_Photo extends ML_Gallery_Import_Source {

    const BASE_PATH = '/wp-content/uploads/photo-gallery';

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function id() {
        return 'photo';
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function label() {
        return __( 'Photo Gallery by 10Web', 'ml-slider-lightbox' );
    }

    /**
     * The source plugin's gallery table name.
     *
     * @since 2.40.0
     */
    private function gallery_table() {
        global $wpdb;
        return $wpdb->prefix . 'bwg_gallery';
    }

    /**
     * 10Web's image table name.
     *
     * @since 2.40.0
     */
    private function image_table() {
        global $wpdb;
        return $wpdb->prefix . 'bwg_image';
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    protected function plugin_files() {
        return array( 'photo-gallery/photo-gallery.php' );
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function is_active() {
        return class_exists( 'BWG', false );
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function detect() {
        global $wpdb;
        $table = $this->gallery_table();
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery
        return $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $table ) ) === $table;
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
        $table = $this->gallery_table();
        // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery
        $rows = $wpdb->get_results( "SELECT id, name FROM {$table} WHERE published = 1 ORDER BY id ASC" );
        if ( ! is_array( $rows ) ) {
            return array();
        }
        $out = array();
        foreach ( $rows as $row ) {
            $out[] = array(
                'id'    => (int) $row->id,
                'title' => $this->clean_text( $row->name ),
                'count' => $this->importable_count( (int) $row->id ),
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
        global $wpdb;
        $table = $this->image_table();
        $rows  = $wpdb->get_results(
            $wpdb->prepare(
                // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
                "SELECT image_url, description, alt, published FROM {$table} WHERE gallery_id = %d ORDER BY id ASC",
                absint( $source_id )
            )
        );
        if ( ! is_array( $rows ) ) {
            return array();
        }

        $images = array();
        foreach ( $rows as $row ) {
            if ( '1' !== (string) $row->published ) {
                continue;
            }
            $url = $this->join_url_path( content_url( 'uploads/photo-gallery' ), $row->image_url );
            $images[] = $this->url_image( $url, $row->description, $row->alt );
        }
        return $images;
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function usage_shortcodes() {
        return array( 'Best_Wordpress_Gallery', 'bwg_images' );
    }
}
