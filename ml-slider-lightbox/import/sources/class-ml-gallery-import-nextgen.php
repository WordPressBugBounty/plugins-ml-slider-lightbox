<?php
/**
 * Import source: NextGEN Gallery.
 *
 * Reads galleries from NextGEN's custom tables (ngg_gallery / ngg_pictures).
 * NextGEN stores its files under its own gallery path (not the media library),
 * so images are referenced by URL and sideloaded on import.
 *
 * @package MetaSlider\Lightbox
 */

namespace MetaSlider\Lightbox;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

/**
 * Import source: Nextgen.
 *
 * @since 2.40.0
 */
class ML_Gallery_Import_Nextgen extends ML_Gallery_Import_Source {

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function id() {
        return 'nextgen';
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function label() {
        return __( 'NextGEN Gallery', 'ml-slider-lightbox' );
    }

    /**
     * The source plugin's gallery table name.
     *
     * @since 2.40.0
     */
    private function gallery_table() {
        global $wpdb;
        return $wpdb->prefix . 'ngg_gallery';
    }

    /**
     * NextGEN's pictures table name.
     *
     * @since 2.40.0
     */
    private function pictures_table() {
        global $wpdb;
        return $wpdb->prefix . 'ngg_pictures';
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    protected function plugin_files() {
        return array( 'nextgen-gallery/nggallery.php' );
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function is_active() {
        return defined( 'NGG_PLUGIN_VERSION' );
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
        $rows = $wpdb->get_results( "SELECT gid, title FROM {$table} ORDER BY gid ASC" );
        if ( ! is_array( $rows ) ) {
            return array();
        }
        $out = array();
        foreach ( $rows as $row ) {
            $out[] = array(
                'id'    => (int) $row->gid,
                'title' => $this->clean_text( $row->title ),
                'count' => $this->importable_count( (int) $row->gid ),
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
        $gallery_table  = $this->gallery_table();
        $pictures_table = $this->pictures_table();

        $path = $wpdb->get_var(
            $wpdb->prepare(
                // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
                "SELECT path FROM {$gallery_table} WHERE gid = %d",
                absint( $source_id )
            )
        );
        if ( ! $path ) {
            return array();
        }

        $rows = $wpdb->get_results(
            $wpdb->prepare(
                // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
                "SELECT filename, description, alttext, exclude FROM {$pictures_table} WHERE galleryid = %d ORDER BY sortorder ASC",
                absint( $source_id )
            )
        );
        if ( ! is_array( $rows ) ) {
            return array();
        }

        $images = array();
        foreach ( $rows as $row ) {
            if ( ! empty( $row->exclude ) ) {
                continue;
            }
            $url = $this->join_url_path( site_url(), trailingslashit( $path ) . $row->filename );
            $images[] = $this->url_image( $url, $row->description, $row->alttext );
        }
        return $images;
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function usage_shortcodes() {
        return array( 'ngg', 'nggallery', 'ngg_images' );
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function usage_blocks() {
        return array( 'imagely/nextgen-gallery' );
    }
}
