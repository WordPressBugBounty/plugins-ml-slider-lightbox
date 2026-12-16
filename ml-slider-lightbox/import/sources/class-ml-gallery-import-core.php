<?php
/**
 * Import source: WordPress core gallery blocks.
 *
 * Finds `core/gallery` blocks across published content and imports each as a
 * gallery. Images are existing attachments referenced by the block, so they are
 * reused from the media library. A source "gallery id" encodes the post id and
 * the block's index within that post: (post_id * 1000) + block_index.
 *
 * @package MetaSlider\Lightbox
 */

namespace MetaSlider\Lightbox;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

/**
 * Import source: Core.
 *
 * @since 2.40.0
 */
class ML_Gallery_Import_Core extends ML_Gallery_Import_Source {

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function id() {
        return 'core';
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function label() {
        return __( 'WordPress Gallery blocks', 'ml-slider-lightbox' );
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function detect() {
        if ( ! function_exists( 'parse_blocks' ) ) {
            return false;
        }
        global $wpdb;
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.NotPrepared
        $count = $wpdb->get_var(
            "SELECT COUNT(*) FROM {$wpdb->posts}
             WHERE post_status = 'publish' AND post_content LIKE '%wp:gallery%'"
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
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.NotPrepared
        $rows = $wpdb->get_results(
            "SELECT ID, post_title, post_content FROM {$wpdb->posts}
             WHERE post_status = 'publish' AND post_content LIKE '%wp:gallery%' ORDER BY ID ASC"
        );
        if ( ! is_array( $rows ) ) {
            return array();
        }

        $out = array();
        foreach ( $rows as $row ) {
            $blocks = $this->collect_gallery_blocks( parse_blocks( $row->post_content ) );
            $total  = count( $blocks );
            $index  = 0;
            foreach ( $blocks as $block ) {
                $index++;
                $ids = $this->extract_image_ids( $block );
                if ( empty( $ids ) ) {
                    continue;
                }
                $title = $this->clean_text( $row->post_title );
                if ( $total > 1 ) {
                    /* translators: 1: post title, 2: gallery number within the post */
                    $title = sprintf( __( '%1$s (Gallery %2$d)', 'ml-slider-lightbox' ), $title, $index );
                }
                $out[] = array(
                    'id'    => ( (int) $row->ID * 1000 ) + $index,
                    'title' => $title,
                    'count' => count( $ids ),
                );
            }
        }
        return $out;
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function get_images( $source_id ) {
        $source_id = (int) $source_id;
        $post_id   = (int) floor( $source_id / 1000 );
        $target    = $source_id % 1000;
        if ( $post_id <= 0 || $target <= 0 ) {
            return array();
        }

        $post = get_post( $post_id );
        if ( ! $post ) {
            return array();
        }

        $blocks = $this->collect_gallery_blocks( parse_blocks( $post->post_content ) );
        if ( ! isset( $blocks[ $target - 1 ] ) ) {
            return array();
        }

        $images = array();
        foreach ( $this->extract_image_ids( $blocks[ $target - 1 ] ) as $attachment_id ) {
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
     * Collect core/gallery blocks without descending into their image blocks.
     *
     * @since 2.40.0
     *
     * @param array $blocks Parsed blocks.
     * @return array
     */
    private function collect_gallery_blocks( $blocks ) {
        $found = array();
        if ( ! is_array( $blocks ) ) {
            return $found;
        }
        foreach ( $blocks as $block ) {
            if ( ! is_array( $block ) ) {
                continue;
            }
            if ( isset( $block['blockName'] ) && 'core/gallery' === $block['blockName'] ) {
                $found[] = $block;
                continue;
            }
            if ( ! empty( $block['innerBlocks'] ) ) {
                $found = array_merge( $found, $this->collect_gallery_blocks( $block['innerBlocks'] ) );
            }
        }
        return $found;
    }

    /**
     * Extract ordered, de-duplicated attachment IDs from a gallery block.
     *
     * @since 2.40.0
     *
     * @param array $block Parsed core/gallery block.
     * @return array<int>
     */
    private function extract_image_ids( $block ) {
        $ids = array();
        if ( ! empty( $block['innerBlocks'] ) && is_array( $block['innerBlocks'] ) ) {
            foreach ( $block['innerBlocks'] as $inner ) {
                if ( isset( $inner['attrs']['id'] ) ) {
                    $ids[] = (int) $inner['attrs']['id'];
                }
            }
        }
        if ( empty( $ids ) && isset( $block['attrs']['ids'] ) && is_array( $block['attrs']['ids'] ) ) {
            foreach ( $block['attrs']['ids'] as $id ) {
                $ids[] = (int) $id;
            }
        }
        return array_values( array_unique( array_filter( $ids ) ) );
    }

    /**
     * {@inheritDoc}
     *
     * @since 2.40.0
     */
    public function get_usage( $source_id ) {
        $post_id = (int) floor( (int) $source_id / 1000 );
        if ( $post_id <= 0 ) {
            return array();
        }
        $post = get_post( $post_id );
        if ( ! $post ) {
            return array();
        }
        return array( array(
            'id'    => $post_id,
            'title' => get_the_title( $post_id ),
            'edit'  => (string) get_edit_post_link( $post_id, 'raw' ),
        ) );
    }
}
