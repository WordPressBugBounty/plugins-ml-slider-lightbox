<?php
/**
 * Base class for a "Import from another gallery plugin" source.
 *
 * A source reads galleries created by a third-party plugin (FooGallery, Envira,
 * Modula, Robo, WordPress core gallery blocks, NextGEN, 10Web Photo
 * Gallery) directly from the database and yields, per gallery, a normalised list
 * of images. The importer then resolves those to attachment IDs (reusing
 * existing attachments, sideloading files where needed) and calls
 * ML_Gallery::createGalleryFromImages().
 *
 * @package MetaSlider\Lightbox
 */

namespace MetaSlider\Lightbox;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

/**
 * Base class for an import source.
 *
 * @since 2.40.0
 */
abstract class ML_Gallery_Import_Source {

    /**
     * Stable identifier for this source (used in requests and keys).
     *
     * @since 2.40.0
     *
     * @return string
     */
    abstract public function id();

    /**
     * Human-readable source name shown in the UI.
     *
     * @since 2.40.0
     *
     * @return string
     */
    abstract public function label();

    /**
     * Plugin files (folder/file.php) of the plugin that owns this data. Empty for data WordPress itself keeps.
     *
     * @since 2.40.0
     *
     * @return string[]
     */
    protected function plugin_files() {
        return array();
    }

    /**
     * Whether the plugin that owns this data is installed, active or not.
     *
     * @since 2.40.0
     *
     * @return bool
     */
    public function is_installed() {
        $files = $this->plugin_files();
        if ( empty( $files ) ) {
            return true;
        }
        foreach ( $files as $file ) {
            if ( file_exists( trailingslashit( WP_PLUGIN_DIR ) . $file ) ) {
                return true;
            }
        }
        return false;
    }

    /**
     * Message shown when the owning plugin is installed but not active.
     *
     * @since 2.40.0
     *
     * @return string
     */
    public function inactive_message() {
        return sprintf(
            /* translators: %s: name of another gallery plugin, e.g. "FooGallery" */
            __( '%s is not active. Activate it to import its galleries.', 'ml-slider-lightbox' ),
            $this->label()
        );
    }

    /**
     * Whether the source plugin is active. Inactive plugins are not offered for import.
     *
     * @since 2.40.0
     *
     * @return bool
     */
    public function is_active() {
        return true;
    }

    /**
     * Whether this source's data is present on the site.
     *
     * @since 2.40.0
     *
     * @return bool
     */
    abstract public function detect();

    /**
     * List the source's importable galleries.
     *
     * @since 2.40.0
     *
     * @return array<int,array{id:int|string,title:string,count:int}>
     */
    abstract public function get_galleries();

    /**
     * Read the images for one source gallery, normalised to a common shape.
     *
     * Each returned image is:
     *   array(
     *     'attachment_id' => int    // existing media library ID (preferred), or 0
     *     'url'           => string // file URL to sideload when no attachment_id
     *     'caption'       => string
     *     'alt'           => string
     *   )
     *
     * @since 2.40.0
     *
     * @param int|string $source_id Source gallery identifier.
     * @return array<int,array<string,mixed>>
     */
    abstract public function get_images( $source_id );

    /**
     * Map this source gallery to one of MetaSlider Gallery's layouts.
     *
     * @since 2.40.0
     *
     * @param int|string $source_id Source gallery identifier.
     * @return string One of grid|masonry|justified|carousel|showcase.
     */
    public function get_layout( $source_id ) {
        return 'grid';
    }

    /**
     * Count the images that will import (those with an attachment ID or URL).
     *
     * @since 2.40.0
     *
     * @param int|string $source_id Source gallery identifier.
     * @return int
     */
    public function importable_count( $source_id ) {
        $count = 0;
        foreach ( $this->get_images( $source_id ) as $image ) {
            if ( ! empty( $image['attachment_id'] ) || ! empty( $image['url'] ) ) {
                $count++;
            }
        }
        return $count;
    }

    /**
     * Shortcode tags this source uses to embed a gallery (e.g. 'foogallery').
     *
     * @since 2.40.0
     *
     * @return string[]
     */
    public function usage_shortcodes() {
        return array();
    }

    /**
     * Block names this source uses to embed a gallery (e.g. 'fooplugins/foogallery').
     *
     * @since 2.40.0
     *
     * @return string[]
     */
    public function usage_blocks() {
        return array();
    }

    /**
     * Find posts/pages where this source gallery is embedded.
     *
     * @since 2.40.0
     *
     * @param int|string $source_id Source gallery identifier.
     * @return array<int,array{id:int,title:string,edit:string}>
     */
    public function get_usage( $source_id ) {
        return $this->scan_usage( (string) $source_id, $this->usage_shortcodes(), $this->usage_blocks() );
    }

    /**
     * Scan post content for a gallery id embedded via the given shortcodes/blocks.
     *
     * @since 2.40.0
     *
     * @param string   $id     Gallery id to match.
     * @param string[] $tags   Shortcode tags.
     * @param string[] $blocks Block names.
     * @return array<int,array{id:int,title:string,edit:string}>
     */
    protected function scan_usage( $id, $tags, $blocks ) {
        if ( ( empty( $tags ) && empty( $blocks ) ) || '' === $id ) {
            return array();
        }

        global $wpdb;

        $patterns = array();
        foreach ( $tags as $tag ) {
            $patterns[] = '%' . $wpdb->esc_like( '[' . $tag ) . '%';
        }
        foreach ( $blocks as $block ) {
            $patterns[] = '%' . $wpdb->esc_like( 'wp:' . $block ) . '%';
        }
        $id_like = '%' . $wpdb->esc_like( $id ) . '%';

        // One fixed query per embed pattern, merged by post ID.
        $found = array();
        foreach ( $patterns as $pattern ) {
            // phpcs:ignore WordPress.DB.DirectDatabaseQuery
            $matches = $wpdb->get_results( $wpdb->prepare(
                "SELECT ID, post_content FROM {$wpdb->posts}
                 WHERE post_status IN ( 'publish', 'draft', 'pending', 'private', 'future' )
                   AND post_content LIKE %s
                   AND post_content LIKE %s
                 ORDER BY ID ASC LIMIT 50",
                $pattern,
                $id_like
            ) );
            if ( ! is_array( $matches ) ) {
                continue;
            }
            foreach ( $matches as $match ) {
                $found[ (int) $match->ID ] = $match;
            }
        }
        ksort( $found );
        $rows = array_slice( array_values( $found ), 0, 50 );

        // Verify the id belongs to the shortcode/block, not an incidental match.
        $regexes = array();
        foreach ( $tags as $tag ) {
            $regexes[] = '/\[' . preg_quote( $tag, '/' ) . '\b[^\]]*\b' . preg_quote( $id, '/' ) . '\b/i';
        }
        foreach ( $blocks as $block ) {
            $regexes[] = '/wp:' . preg_quote( $block, '/' ) . '\b[^>]*\b' . preg_quote( $id, '/' ) . '\b/i';
        }

        $out = array();
        foreach ( $rows as $row ) {
            foreach ( $regexes as $regex ) {
                if ( preg_match( $regex, (string) $row->post_content ) ) {
                    $out[] = array(
                        'id'    => (int) $row->ID,
                        'title' => get_the_title( $row->ID ),
                        'edit'  => (string) get_edit_post_link( $row->ID, 'raw' ),
                    );
                    break;
                }
            }
        }
        return $out;
    }

    /**
     * Sanitise a plain-text value (strip tags, trim).
     *
     * @since 2.40.0
     *
     * @param mixed $value Raw value.
     * @return string
     */
    protected function clean_text( $value ) {
        return sanitize_text_field( wp_strip_all_tags( (string) $value ) );
    }

    /**
     * Build a normalised image entry from an existing attachment ID.
     *
     * @since 2.40.0
     *
     * @param int    $attachment_id Attachment ID.
     * @param string $caption       Caption.
     * @param string $alt           Alt text.
     * @return array<string,mixed>
     */
    protected function attachment_image( $attachment_id, $caption = '', $alt = '' ) {
        return array(
            'attachment_id' => (int) $attachment_id,
            'url'           => '',
            'caption'       => $this->clean_text( $caption ),
            'alt'           => $this->clean_text( $alt ),
        );
    }

    /**
     * Build a normalised image entry from a file URL (to be sideloaded).
     *
     * @since 2.40.0
     *
     * @param string $url     Absolute file URL.
     * @param string $caption Caption.
     * @param string $alt     Alt text.
     * @return array<string,mixed>
     */
    protected function url_image( $url, $caption = '', $alt = '' ) {
        return array(
            'attachment_id' => 0,
            'url'           => esc_url_raw( $url ),
            'caption'       => $this->clean_text( $caption ),
            'alt'           => $this->clean_text( $alt ),
        );
    }

    /**
     * Join a base URL and stored file path, encoding each path segment.
     *
     * Third-party gallery tables often store bare filesystem-ish paths, not URLs.
     * Encode segments here so sideload URLs survive spaces and similar characters.
     *
     * @since 2.40.0
     *
     * @param string $base_url Base URL.
     * @param string $path     Relative file path.
     * @return string Encoded URL.
     */
    protected function join_url_path( $base_url, $path ) {
        $segments = array_filter( explode( '/', str_replace( '\\', '/', (string) $path ) ), 'strlen' );
        $segments = array_map(
            function ( $segment ) {
                return rawurlencode( rawurldecode( $segment ) );
            },
            $segments
        );

        return trailingslashit( $base_url ) . implode( '/', $segments );
    }
}
