<?php
/**
 * MetaSlider Downloads gallery item.
 *
 * One editor tile stands for a set of downloads from MetaSlider Downloads, picked
 * by hand or by category and tag. Gallery items are attachment ids, so the set
 * lives on a file-less attachment (the handle). At render time the handle expands
 * into one image item per download, each with its own caption and download link.
 *
 * @package MetaSlider\Lightbox
 * @since 2.40.0
 */

namespace MetaSlider\Lightbox;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class GalleryDownloads {

    /** Handle mime. Not image/ or video/, so the gallery treats it as a plain item. */
    const MIME = 'application/x-ml-downloads';

    /** Handle meta: the saved settings. */
    const META = '_ml_downloads';

    /** Handle meta: settings changed in the editor, shown only in the live preview until the gallery is saved. */
    const DRAFT_META = '_ml_downloads_draft';

    /** The gallery's live-preview REST route. */
    const PREVIEW_ROUTE = '/ml-slider-lightbox/v1/gallery/preview';

    /** Download post type and image meta, as MetaSlider Downloads registers them. */
    const POST_TYPE      = 'metaslider_file';
    const THUMBNAIL_META = 'metaslider_downloads_upload_thumbnail';

    /** Plugin name and wordpress.org slug, kept out of translatable strings. */
    const PLUGIN_NAME = 'MetaSlider Downloads';
    const PLUGIN_SLUG = 'metaslider-downloads';

    const LOGO      = 'assets/images/downloads-item.svg';
    const LOGO_SIZE = 600;

    const MAX_LIMIT    = 100;
    const MAX_SELECTED = 100;

    const SOURCES = array( 'taxonomies', 'selected' );
    const ORDERBY = array( 'date', 'ID', 'author', 'title', 'name', 'modified', 'rand' );

    /** The download button shortcode, with the same colours as the WooCommerce Add to Cart button. */
    const BUTTON_TAG = '[metaslider_gallery_download_button background="#dd6923" color="#ffffff" background-hover="#c45a1a" color-hover="#ffffff"]';

    /** Caption a new item starts with. The tile's caption is the template for every download. */
    const DEFAULT_CAPTION = '<p>{title}</p>' . self::BUTTON_TAG;

    /** Button colour options => the CSS variable each sets. The lightbox caption keeps only these. */
    const BUTTON_COLORS = array(
        'background'       => '--ml-dl-bg',
        'color'            => '--ml-dl-color',
        'background-hover' => '--ml-dl-bg-hover',
        'color-hover'      => '--ml-dl-color-hover',
    );

    /** Download being captioned, the shortcode's default. */
    private static $captioning = 0;

    /** Whether this request renders the editor's live preview. */
    private static $preview = false;

    /**
     * Wire the item into the gallery and WordPress.
     *
     * @since 2.40.0
     * @return void
     */
    public static function registerHooks() {
        $class = __CLASS__;

        add_filter( 'ml_gallery_items', array( $class, 'items' ), 5, 4 );
        add_shortcode( 'metaslider_gallery_download_button', array( $class, 'buttonShortcode' ) );

        add_filter( 'wp_get_attachment_image_src', array( $class, 'attachmentImageSrc' ), 10, 2 );
        // Between the add-on's video entries (10) and WooCommerce (20).
        add_action( 'ml_gallery_add_menu_items', array( $class, 'renderMenuItem' ), 15 );
        add_action( 'ml_gallery_pro_item_controls', array( $class, 'renderItemControls' ), 10, 2 );
        add_action( 'admin_footer', array( $class, 'renderModal' ) );
        add_action( 'admin_enqueue_scripts', array( $class, 'enqueueEditorAssets' ), 20 );
        add_action( 'wp_ajax_ml_gallery_downloads_save', array( $class, 'ajaxSave' ) );
        add_action( 'wp_ajax_ml_gallery_downloads_search', array( $class, 'ajaxSearch' ) );

        add_filter( 'rest_request_before_callbacks', array( $class, 'detectPreview' ), 10, 3 );
        add_action( 'ml_save_gallery_pro', array( $class, 'commitDrafts' ), 20 );
        add_action( 'ml_duplicate_gallery_pro', array( $class, 'duplicateHandles' ), 10, 2 );
    }

    /**
     * Whether MetaSlider Downloads is active.
     *
     * @since 2.40.0
     * @return bool
     */
    public static function isActive() {
        return function_exists( 'metaslider_downloads_get_download_url' ) && post_type_exists( self::POST_TYPE );
    }

    /**
     * Whether an attachment is a downloads handle.
     *
     * @since 2.40.0
     * @param int $attachment_id Attachment id.
     * @return bool
     */
    public static function isHandle( $attachment_id ) {
        $attachment_id = absint( $attachment_id );

        return $attachment_id && self::MIME === get_post_mime_type( $attachment_id );
    }

    /**
     * Default settings.
     *
     * @since 2.40.0
     * @return array
     */
    public static function defaults() {
        return array(
            'source'     => 'taxonomies',
            'downloads'  => array(),
            // Term ids by taxonomy; none picked means every download.
            'taxonomies' => array(),
            'orderby'    => 'date',
            'order'      => 'DESC',
            'limit'      => 12,
        );
    }

    /**
     * Whitelist every field. Runs on save and on read, so edited meta never reaches a query.
     *
     * @since 2.40.0
     * @param mixed $raw Raw settings.
     * @return array
     */
    public static function sanitize( $raw ) {
        $raw      = is_array( $raw ) ? $raw : array();
        $defaults = self::defaults();
        $pick     = function ( $key, array $allowed ) use ( $raw, $defaults ) {
            $value = isset( $raw[ $key ] ) && is_string( $raw[ $key ] ) ? $raw[ $key ] : '';
            return in_array( $value, $allowed, true ) ? $value : $defaults[ $key ];
        };

        $source  = $pick( 'source', self::SOURCES );
        $orderby = $pick( 'orderby', self::ORDERBY );

        $downloads = isset( $raw['downloads'] ) ? (array) $raw['downloads'] : array();
        $downloads = array_slice( array_values( array_unique( array_filter( array_map( 'absint', $downloads ) ) ) ), 0, self::MAX_SELECTED );

        $taxonomies = array();
        foreach ( ( isset( $raw['taxonomies'] ) && is_array( $raw['taxonomies'] ) ) ? $raw['taxonomies'] : array() as $taxonomy => $terms ) {
            $taxonomy = sanitize_key( (string) $taxonomy );
            $terms    = array_slice( array_values( array_unique( array_filter( array_map( 'absint', (array) $terms ) ) ) ), 0, 200 );
            if ( '' !== $taxonomy && $terms && count( $taxonomies ) < 30 ) {
                $taxonomies[ $taxonomy ] = $terms;
            }
        }

        $limit = isset( $raw['limit'] ) ? absint( $raw['limit'] ) : $defaults['limit'];

        return array(
            'source'     => $source,
            'downloads'  => $downloads,
            'taxonomies' => $taxonomies,
            'orderby'    => $orderby,
            'order'      => ( isset( $raw['order'] ) && 'ASC' === strtoupper( (string) $raw['order'] ) ) ? 'ASC' : 'DESC',
            'limit'      => max( 1, min( self::MAX_LIMIT, $limit ? $limit : $defaults['limit'] ) ),
        );
    }

    /**
     * The item's settings: saved, or the unsaved draft on the live preview.
     *
     * @since 2.40.0
     * @param int $attachment_id Handle id.
     * @return array
     */
    public static function settingsFor( $attachment_id ) {
        $attachment_id = absint( $attachment_id );

        if ( self::$preview ) {
            $draft = self::draftFor( $attachment_id );
            if ( null !== $draft ) {
                return $draft;
            }
        }

        return self::sanitize( get_post_meta( $attachment_id, self::META, true ) );
    }

    /**
     * rest_request_before_callbacks: note a live-preview render, so drafts show there only.
     *
     * @since 2.40.0
     * @param mixed $response Response so far.
     * @param mixed $handler  Route handler.
     * @param mixed $request  Request.
     * @return mixed
     */
    public static function detectPreview( $response, $handler = null, $request = null ) {
        if ( is_object( $request ) && method_exists( $request, 'get_route' ) && self::PREVIEW_ROUTE === $request->get_route() ) {
            self::$preview = true;
        }

        return $response;
    }

    /**
     * Test seam for the live-preview flag.
     *
     * @since 2.40.0
     * @param bool $preview Whether this is a preview render.
     * @return void
     */
    public static function setPreview( $preview ) {
        self::$preview = (bool) $preview;
    }

    /**
     * Taxonomies offered as filters: every download taxonomy with an admin screen.
     *
     * @since 2.40.0
     * @return \WP_Taxonomy[]
     */
    public static function filterTaxonomies() {
        return array_values(
            array_filter(
                (array) get_object_taxonomies( self::POST_TYPE, 'objects' ),
                function ( $taxonomy ) {
                    return is_object( $taxonomy ) && ! empty( $taxonomy->show_ui );
                }
            )
        );
    }

    /**
     * get_posts() arguments for a settings array, or null when nothing can match.
     *
     * @since 2.40.0
     * @param array $settings Settings.
     * @return array|null
     */
    public static function queryArgs( array $settings ) {
        $settings = self::sanitize( $settings );

        $args = array(
            'post_type'        => self::POST_TYPE,
            'post_status'      => 'publish',
            'fields'           => 'ids',
            'numberposts'      => $settings['limit'],
            'no_found_rows'    => true,
            'suppress_filters' => false,
        );

        if ( 'selected' === $settings['source'] ) {
            if ( ! $settings['downloads'] ) {
                return null;
            }
            $args['post__in']    = $settings['downloads'];
            $args['numberposts'] = count( $settings['downloads'] );
        } else {
            // A download in any picked term of any taxonomy.
            $terms = array( 'relation' => 'OR' );
            foreach ( $settings['taxonomies'] as $taxonomy => $term_ids ) {
                if ( is_object_in_taxonomy( self::POST_TYPE, $taxonomy ) ) {
                    $terms[] = array( 'taxonomy' => $taxonomy, 'field' => 'term_id', 'terms' => $term_ids );
                }
            }
            if ( count( $terms ) > 1 ) {
                $args['tax_query'] = array( $terms ); // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_tax_query -- bounded by numberposts.
            } elseif ( $settings['taxonomies'] ) {
                // Terms were picked but their taxonomies are gone: match nothing, not everything.
                return null;
            }
        }

        $args['orderby'] = $settings['orderby'];
        $args['order']   = $settings['order'];

        return $args;
    }

    /**
     * Download ids for a settings array, in display order.
     *
     * @since 2.40.0
     * @param array $settings Settings.
     * @return int[]
     */
    public static function downloadIds( array $settings ) {
        if ( ! self::isActive() ) {
            return array();
        }

        $args = self::queryArgs( $settings );

        return null === $args ? array() : array_map( 'intval', (array) get_posts( $args ) );
    }

    // ── Frontend ─────────────────────────────────────────────────────────── //

    /**
     * ml_gallery_items: replace each handle with one image item per download. The editor keeps the handle.
     *
     * @since 2.40.0
     * @param array      $items      Resolved items.
     * @param int        $gallery_id Gallery id.
     * @param string     $context    'render' or 'editor'.
     * @param array|null $settings   Render settings.
     * @return array
     */
    public static function items( $items, $gallery_id, $context = 'render', $settings = null ) {
        if ( 'render' !== $context || ! is_array( $items ) ) {
            return $items;
        }

        $out = array();

        foreach ( $items as $item ) {
            if ( ! isset( $item['mime'] ) || self::MIME !== $item['mime'] ) {
                $out[] = $item;
                continue;
            }

            $handle   = isset( $item['key'] ) ? (int) $item['key'] : 0;
            $template = isset( $item['caption'] ) ? trim( wp_kses_post( (string) $item['caption'] ) ) : '';

            foreach ( self::downloadIds( self::settingsFor( $handle ) ) as $download_id ) {
                $out[] = self::downloadItem( $download_id, $handle, $template );
            }
        }

        return $out;
    }

    /**
     * One rendered item for a download. Its image is the download's image when that is in the Media Library, else the handle's logo.
     *
     * @since 2.40.0
     * @param int    $download_id Download id.
     * @param int    $handle      Handle id.
     * @param string $template    Caption template.
     * @return array
     */
    public static function downloadItem( $download_id, $handle, $template ) {
        $image = self::thumbId( $download_id );
        $key   = $image ? $image : (int) $handle;
        $url   = self::needsDownloadPage( $download_id ) ? '' : self::buttonUrl( $download_id );

        return array(
            'type'          => 'image',
            'key'           => $key,
            'src'           => '',
            'poster'        => '',
            'thumb'         => '',
            'width'         => 0,
            'height'        => 0,
            'mime'          => (string) get_post_mime_type( $key ),
            'caption'       => '',
            'caption_html'  => '' !== $template ? self::caption( $template, $download_id ) : '',
            'thumb_caption' => '' !== $template ? self::caption( $template, $download_id, 'thumb' ) : '',
            'alt'           => wp_strip_all_tags( (string) get_the_title( $download_id ) ),
            // The lightbox download icon gets the file only when no download page check stands in the way.
            'download_url'  => $url,
            'download_id'   => (int) $download_id,
        );
    }

    /**
     * Media Library id of a download's image, or 0 when it has none there.
     *
     * @since 2.40.0
     * @param int $download_id Download id.
     * @return int
     */
    public static function thumbId( $download_id ) {
        $url = (string) get_post_meta( $download_id, self::THUMBNAIL_META, true );
        $id  = '' === $url ? 0 : (int) attachment_url_to_postid( $url );

        return ( $id && wp_attachment_is_image( $id ) ) ? $id : 0;
    }

    /**
     * Whether the file is behind a password, terms or reCAPTCHA, which only its download page can show.
     *
     * @since 2.40.0
     * @param int $download_id Download id.
     * @return bool
     */
    public static function needsDownloadPage( $download_id ) {
        $post = get_post( $download_id );

        if ( $post && '' !== (string) $post->post_password ) {
            return true;
        }

        $options  = get_option( 'metaslider_downloads_options' );
        $advanced = get_option( 'metaslider_downloads_advanced_options' );

        return isset( $options['termscond_enable'] ) || isset( $advanced['recaptcha_enable'] );
    }

    /**
     * Where the download button goes: MetaSlider Downloads' own download link, or the download page when it has checks.
     *
     * @since 2.40.0
     * @param int $download_id Download id.
     * @return string
     */
    public static function buttonUrl( $download_id ) {
        if ( self::needsDownloadPage( $download_id ) ) {
            return (string) get_permalink( $download_id );
        }

        return function_exists( 'metaslider_downloads_get_download_url' )
            ? (string) metaslider_downloads_get_download_url( $download_id )
            : '';
    }

    /**
     * The download button text set on the download, or MetaSlider Downloads' default.
     *
     * @since 2.40.0
     * @param int $download_id Download id.
     * @return string
     */
    public static function buttonText( $download_id ) {
        if ( function_exists( 'metaslider_downloads_get_dl_button_text' ) ) {
            return (string) metaslider_downloads_get_dl_button_text( $download_id );
        }

        return __( 'Download', 'ml-slider-lightbox' );
    }

    /**
     * The download's description, as MetaSlider Downloads shows it.
     *
     * @since 2.40.0
     * @param int $download_id Download id.
     * @return string
     */
    public static function description( $download_id ) {
        if ( function_exists( 'metaslider_downloads_get_item_description_output' ) ) {
            return (string) metaslider_downloads_get_item_description_output( $download_id );
        }

        return wp_kses_post( (string) get_post_meta( $download_id, 'metaslider_downloads_description', true ) );
    }

    // ── Captions ────────────────────────────────────────────────────────── //

    /**
     * Template tags offered in the editor, label => tag. Same names as the MetaSlider slide type.
     *
     * @since 2.40.0
     * @return array<string, string>
     */
    public static function templateTags() {
        return array(
            __( 'File Title', 'ml-slider-lightbox' )        => '{title}',
            __( 'File ID', 'ml-slider-lightbox' )           => '{id}',
            __( 'File Page Link', 'ml-slider-lightbox' )    => '{link}',
            __( 'File Date', 'ml-slider-lightbox' )         => '{date}',
            __( 'Description', 'ml-slider-lightbox' )       => '{content}',
            __( 'File Categories', 'ml-slider-lightbox' )   => '{cats}',
            __( 'File Tags', 'ml-slider-lightbox' )         => '{tags}',
            __( 'File Size', 'ml-slider-lightbox' )         => '{size}',
            __( 'File Version', 'ml-slider-lightbox' )      => '{version}',
            __( 'Download Count', 'ml-slider-lightbox' )    => '{count}',
            __( 'Download URL', 'ml-slider-lightbox' )      => '{download_url}',
            __( 'Button Text', 'ml-slider-lightbox' )       => '{button_text}',
            __( 'Download Button', 'ml-slider-lightbox' )   => self::BUTTON_TAG,
        );
    }

    /**
     * A caption from the template for one download. 'thumb' is for the tile, itself a link: shortcodes and links are dropped.
     *
     * @since 2.40.0
     * @param string $template    Caption template.
     * @param int    $download_id Download id.
     * @param string $context     'lightbox' or 'thumb'.
     * @return string
     */
    public static function caption( $template, $download_id, $context = 'lightbox' ) {
        $template = (string) $template;
        if ( '' === trim( $template ) || ! get_post( $download_id ) ) {
            return '';
        }

        $tags = array(
            '{title}'        => function () use ( $download_id ) {
                return esc_html( wp_strip_all_tags( (string) get_the_title( $download_id ) ) );
            },
            '{id}'           => function () use ( $download_id ) {
                return (string) (int) $download_id;
            },
            '{link}'         => function () use ( $download_id ) {
                return esc_url( (string) get_permalink( $download_id ) );
            },
            '{date}'         => function () use ( $download_id ) {
                return esc_html( (string) get_the_date( '', $download_id ) );
            },
            '{content}'      => function () use ( $download_id ) {
                return esc_html( trim( wp_strip_all_tags( self::description( $download_id ) ) ) );
            },
            '{cats}'         => function () use ( $download_id ) {
                return self::termNames( $download_id, 'metaslider_file_cat' );
            },
            '{tags}'         => function () use ( $download_id ) {
                return self::termNames( $download_id, 'metaslider_file_tags' );
            },
            '{size}'         => function () use ( $download_id ) {
                return esc_html( (string) get_post_meta( $download_id, 'metaslider_downloads_item_file_size', true ) );
            },
            '{version}'      => function () use ( $download_id ) {
                return esc_html( (string) get_post_meta( $download_id, 'metaslider_downloads_item_version', true ) );
            },
            '{count}'        => function () use ( $download_id ) {
                return function_exists( 'metaslider_downloads_get_download_count_for_post' )
                    ? (string) (int) metaslider_downloads_get_download_count_for_post( $download_id )
                    : '';
            },
            '{download_url}' => function () use ( $download_id ) {
                return esc_url( self::buttonUrl( $download_id ) );
            },
            '{button_text}'  => function () use ( $download_id ) {
                return esc_html( self::buttonText( $download_id ) );
            },
        );

        $values = array();
        foreach ( $tags as $tag => $value ) {
            if ( false !== strpos( $template, $tag ) ) {
                // Download data never runs as a shortcode.
                $values[ $tag ] = str_replace( array( '[', ']' ), array( '&#91;', '&#93;' ), (string) $value() );
            }
        }

        $html = $values ? strtr( $template, $values ) : $template;

        if ( 'thumb' === $context ) {
            return trim( wp_kses( strip_shortcodes( $html ), self::thumbTags() ) );
        }

        $previous         = self::$captioning;
        self::$captioning = (int) $download_id;
        $html             = trim( do_shortcode( $html ) );
        self::$captioning = $previous;

        return $html;
    }

    /**
     * A download's term names, comma separated.
     *
     * @since 2.40.0
     * @param int    $download_id Download id.
     * @param string $taxonomy    Taxonomy.
     * @return string
     */
    private static function termNames( $download_id, $taxonomy ) {
        $terms = get_the_terms( $download_id, $taxonomy );
        if ( ! is_array( $terms ) ) {
            return '';
        }

        return esc_html( implode( ', ', wp_list_pluck( $terms, 'name' ) ) );
    }

    /**
     * Formatting a tile caption may keep: paragraphs and inline text.
     *
     * @since 2.40.0
     * @return array
     */
    private static function thumbTags() {
        return array(
            'p' => array(), 'strong' => array(), 'b' => array(), 'em' => array(), 'i' => array(), 'br' => array(), 'span' => array(),
        );
    }

    /**
     * [metaslider_gallery_download_button id="" background="" color="" background-hover="" color-hover=""]: the download button.
     *
     * @since 2.40.0
     * @param array|string $atts Shortcode options.
     * @return string
     */
    public static function buttonShortcode( $atts = array() ) {
        $atts        = is_array( $atts ) ? $atts : array();
        $download_id = isset( $atts['id'] ) ? absint( $atts['id'] ) : 0;
        $download_id = $download_id ? $download_id : self::$captioning;

        if ( ! $download_id || ! self::isActive() || self::POST_TYPE !== get_post_type( $download_id ) || 'publish' !== get_post_status( $download_id ) ) {
            return '';
        }

        $url = self::buttonUrl( $download_id );
        if ( '' === $url ) {
            return '';
        }

        $style = array();
        foreach ( self::BUTTON_COLORS as $attr => $var ) {
            $color = isset( $atts[ $attr ] ) ? sanitize_hex_color( trim( (string) $atts[ $attr ] ) ) : '';
            if ( $color ) {
                $style[] = $var . ':' . $color;
            }
        }

        $target = get_post_meta( $download_id, 'metaslider_downloads_item_new_window', true ) ? ' target="_blank" rel="noopener"' : '';

        return '<a class="ml-dl-button" href="' . esc_url( $url ) . '"'
            . ( $style ? ' style="' . esc_attr( implode( ';', $style ) ) . '"' : '' )
            . $target . '>' . esc_html( self::buttonText( $download_id ) ) . '</a>';
    }

    // ── Editor ──────────────────────────────────────────────────────────── //

    /**
     * URL of the tile logo.
     *
     * @since 2.40.0
     * @return string
     */
    public static function logoUrl() {
        return ML_SLIDER_LIGHTBOX_URL . self::LOGO;
    }

    /**
     * wp_get_attachment_image_src: a handle has no file, so it shows the Downloads logo.
     *
     * @since 2.40.0
     * @param array|false $image         Image data.
     * @param int         $attachment_id Attachment id.
     * @return array|false
     */
    public static function attachmentImageSrc( $image, $attachment_id ) {
        if ( ! self::isHandle( $attachment_id ) ) {
            return $image;
        }

        return array( self::logoUrl(), self::LOGO_SIZE, self::LOGO_SIZE, false );
    }

    /**
     * Title for the handle, shown in the Media Library and the editor.
     *
     * @since 2.40.0
     * @param array $settings Sanitized settings.
     * @return string
     */
    public static function summary( array $settings ) {
        if ( 'taxonomies' === $settings['source'] ) {
            $names = array();
            foreach ( $settings['taxonomies'] as $term_ids ) {
                foreach ( $term_ids as $term_id ) {
                    $term = get_term( $term_id );
                    if ( $term && ! is_wp_error( $term ) ) {
                        $names[] = $term->name;
                    }
                }
            }

            return $names
                /* translators: %s: comma-separated category or tag names */
                ? sprintf( __( 'Files: %s', 'ml-slider-lightbox' ), implode( ', ', $names ) )
                : __( 'Files: all', 'ml-slider-lightbox' );
        }

        $count = count( $settings['downloads'] );
        /* translators: %d: number of files */
        return sprintf( _n( 'Files: %d file', 'Files: %d files', $count, 'ml-slider-lightbox' ), $count );
    }

    /**
     * Create or update a handle from raw settings.
     *
     * @since 2.40.0
     * @param int   $attachment_id Handle id, 0 to create one.
     * @param mixed $raw           Raw settings.
     * @return int Handle id, or 0 on failure.
     */
    public static function save( $attachment_id, $raw ) {
        $settings = self::sanitize( $raw );
        $title    = self::summary( $settings );

        if ( $attachment_id ) {
            if ( ! self::isHandle( $attachment_id ) ) {
                return 0;
            }
            wp_update_post( array( 'ID' => (int) $attachment_id, 'post_title' => $title ) );
        } else {
            $attachment_id = wp_insert_attachment(
                array(
                    'post_title'     => $title,
                    'post_mime_type' => self::MIME,
                    'post_status'    => 'inherit',
                ),
                false,
                0,
                true
            );

            if ( is_wp_error( $attachment_id ) || ! $attachment_id ) {
                return 0;
            }
        }

        update_post_meta( $attachment_id, self::META, $settings );
        delete_post_meta( $attachment_id, self::DRAFT_META );

        return (int) $attachment_id;
    }

    /**
     * Keep edited settings as a draft until the gallery is saved.
     *
     * @since 2.40.0
     * @param int   $attachment_id Handle id.
     * @param mixed $raw           Raw settings.
     * @return bool
     */
    public static function saveDraft( $attachment_id, $raw ) {
        if ( ! self::isHandle( $attachment_id ) ) {
            return false;
        }

        update_post_meta( (int) $attachment_id, self::DRAFT_META, self::sanitize( $raw ) );

        return true;
    }

    /**
     * The draft, or null when there is none.
     *
     * @since 2.40.0
     * @param int $attachment_id Handle id.
     * @return array|null
     */
    public static function draftFor( $attachment_id ) {
        $draft = get_post_meta( absint( $attachment_id ), self::DRAFT_META, true );

        return ( is_array( $draft ) && $draft ) ? self::sanitize( $draft ) : null;
    }

    /**
     * Handle ids among a gallery's saved items.
     *
     * @since 2.40.0
     * @param int $gallery_id Gallery id.
     * @return int[]
     */
    private static function handlesIn( $gallery_id ) {
        $ids = get_post_meta( absint( $gallery_id ), '_ml_gallery_images', true );

        return array_values( array_filter( array_map( 'absint', is_array( $ids ) ? $ids : array() ), array( __CLASS__, 'isHandle' ) ) );
    }

    /**
     * ml_save_gallery_pro, after the gallery stored its items: commit drafts. The nonce is checked again here.
     *
     * @since 2.40.0
     * @param int $gallery_id Gallery id.
     * @return void
     */
    public static function commitDrafts( $gallery_id ) {
        if ( ! isset( $_POST['ml_gallery_nonce'] )
            || ! wp_verify_nonce( sanitize_key( wp_unslash( $_POST['ml_gallery_nonce'] ) ), 'ml_save_gallery' )
            || ! current_user_can( 'manage_options' ) ) {
            return;
        }

        foreach ( self::handlesIn( $gallery_id ) as $handle ) {
            $draft = self::draftFor( $handle );
            if ( null !== $draft ) {
                self::save( $handle, $draft );
            }
        }
    }

    /**
     * ml_duplicate_gallery_pro: give the copy its own handles, moving their captions to the new ids.
     *
     * @since 2.40.0
     * @param int $old_gallery_id Original gallery id.
     * @param int $new_gallery_id Copy's id.
     * @return void
     */
    public static function duplicateHandles( $old_gallery_id, $new_gallery_id ) {
        $new_gallery_id = absint( $new_gallery_id );
        $ids            = get_post_meta( $new_gallery_id, '_ml_gallery_images', true );
        if ( ! is_array( $ids ) || ! $ids ) {
            return;
        }

        $captions = get_post_meta( $new_gallery_id, '_ml_gallery_captions', true );
        $captions = is_array( $captions ) ? $captions : array();
        $changed  = false;

        foreach ( $ids as $i => $id ) {
            $id = absint( $id );
            if ( ! self::isHandle( $id ) ) {
                continue;
            }

            $copy = self::save( 0, get_post_meta( $id, self::META, true ) );
            if ( ! $copy ) {
                continue;
            }

            $ids[ $i ] = $copy;
            $changed   = true;
            if ( array_key_exists( $id, $captions ) ) {
                $captions[ $copy ] = $captions[ $id ];
                unset( $captions[ $id ] );
            }
        }

        if ( $changed ) {
            update_post_meta( $new_gallery_id, '_ml_gallery_images', $ids );
            update_post_meta( $new_gallery_id, '_ml_gallery_captions', $captions );
        }
    }

    /**
     * The prepared attachment the editor's tile builder reads, with the logo for the missing file.
     *
     * @since 2.40.0
     * @param int        $attachment_id Handle id.
     * @param array|null $settings      Settings to show, else the stored ones.
     * @return array
     */
    public static function attachmentForJs( $attachment_id, $settings = null ) {
        $data = (array) wp_prepare_attachment_for_js( $attachment_id );
        $logo = array( 'url' => self::logoUrl(), 'width' => self::LOGO_SIZE, 'height' => self::LOGO_SIZE );

        $data['sizes']       = array( 'thumbnail' => $logo, 'medium' => $logo, 'full' => $logo );
        $data['url']         = $logo['url'];
        $data['mlDownloads'] = self::editorState( $attachment_id, $settings );

        return $data;
    }

    /**
     * Settings plus the titles of picked downloads, for re-opening the modal.
     *
     * @since 2.40.0
     * @param int        $attachment_id Handle id.
     * @param array|null $settings      Settings, else the stored ones.
     * @return array
     */
    public static function editorState( $attachment_id, $settings = null ) {
        $settings = is_array( $settings ) ? self::sanitize( $settings ) : self::settingsFor( $attachment_id );
        $titles   = array();

        foreach ( $settings['downloads'] as $download_id ) {
            $titles[] = array( 'id' => $download_id, 'title' => wp_strip_all_tags( (string) get_the_title( $download_id ) ) );
        }

        return array( 'settings' => $settings, 'titles' => $titles );
    }

    /**
     * AJAX: create or update a handle.
     *
     * @since 2.40.0
     * @return void
     */
    public static function ajaxSave() {
        if ( ! check_ajax_referer( 'ml_gallery_downloads', '_wpnonce', false ) || ! current_user_can( 'manage_options' ) ) {
            wp_send_json_error( array( 'message' => __( 'Permission denied.', 'ml-slider-lightbox' ) ), 403 );
            return;
        }

        if ( ! self::isActive() ) {
            /* translators: %s: MetaSlider Downloads, the plugin name */
            wp_send_json_error( array( 'message' => sprintf( __( '%s is not active.', 'ml-slider-lightbox' ), self::PLUGIN_NAME ) ), 400 );
            return;
        }

        $id  = isset( $_POST['id'] ) ? absint( $_POST['id'] ) : 0;
        $raw = isset( $_POST['settings'] ) && is_array( $_POST['settings'] ) ? wp_unslash( $_POST['settings'] ) : array(); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- every field is whitelisted in sanitize().

        $settings = self::sanitize( $raw );

        if ( ! self::downloadIds( $settings ) ) {
            wp_send_json_error( array( 'message' => __( 'No files match these settings.', 'ml-slider-lightbox' ) ), 400 );
            return;
        }

        // A new item is in no saved gallery yet; an existing one may be live, so it waits as a draft.
        $saved = $id ? ( self::saveDraft( $id, $settings ) ? $id : 0 ) : self::save( 0, $settings );

        if ( ! $saved ) {
            wp_send_json_error( array( 'message' => __( 'Could not save these files.', 'ml-slider-lightbox' ) ), $id ? 400 : 500 );
            return;
        }

        wp_send_json_success( self::attachmentForJs( $saved, $settings ) );
    }

    /**
     * AJAX: published downloads whose title matches, or the download with that id.
     *
     * @since 2.40.0
     * @return void
     */
    public static function ajaxSearch() {
        if ( ! check_ajax_referer( 'ml_gallery_downloads', '_wpnonce', false ) || ! current_user_can( 'manage_options' ) ) {
            wp_send_json_error( array( 'message' => __( 'Permission denied.', 'ml-slider-lightbox' ) ), 403 );
            return;
        }

        $term = isset( $_POST['term'] ) ? sanitize_text_field( wp_unslash( $_POST['term'] ) ) : '';

        if ( '' === $term || ! self::isActive() ) {
            wp_send_json_success( array() );
            return;
        }

        $args = array(
            'post_type'     => self::POST_TYPE,
            'post_status'   => 'publish',
            'fields'        => 'ids',
            'numberposts'   => 20,
            'no_found_rows' => true,
            'orderby'       => 'title',
            'order'         => 'ASC',
        );

        if ( ctype_digit( $term ) ) {
            $args['post__in'] = array( absint( $term ) );
        } else {
            $args['s'] = $term;
        }

        $results = array();
        foreach ( (array) get_posts( $args ) as $id ) {
            $results[] = array( 'id' => (int) $id, 'title' => wp_strip_all_tags( (string) get_the_title( $id ) ) );
        }

        wp_send_json_success( $results );
    }

    /**
     * Install, activate or update link for MetaSlider Downloads, or null when the user can't.
     *
     * @since 2.40.0
     * @return array|null url and label.
     */
    public static function installAction() {
        if ( ! function_exists( 'get_plugins' ) ) {
            require_once ABSPATH . 'wp-admin/includes/plugin.php';
        }

        foreach ( array_keys( (array) get_plugins() ) as $path ) {
            if ( 0 === strpos( $path, self::PLUGIN_SLUG . '/' ) ) {
                // Active but older than 1.1.0, which added the functions galleries need
                if ( is_plugin_active( $path ) ) {
                    if ( ! current_user_can( 'update_plugins' ) ) {
                        return null;
                    }

                    return array(
                        'url'   => self_admin_url( 'plugins.php?plugin_status=upgrade' ),
                        /* translators: %s: MetaSlider Downloads, the plugin name */
                        'label' => sprintf( __( 'Update %s', 'ml-slider-lightbox' ), self::PLUGIN_NAME ),
                    );
                }

                if ( ! current_user_can( 'activate_plugins' ) ) {
                    return null;
                }

                return array(
                    'url'   => wp_nonce_url( self_admin_url( 'plugins.php?action=activate&plugin=' . rawurlencode( $path ) ), 'activate-plugin_' . $path ),
                    /* translators: %s: MetaSlider Downloads, the plugin name */
                    'label' => sprintf( __( 'Activate %s', 'ml-slider-lightbox' ), self::PLUGIN_NAME ),
                );
            }
        }

        if ( ! current_user_can( 'install_plugins' ) ) {
            return null;
        }

        return array(
            'url'   => wp_nonce_url( self_admin_url( 'update.php?action=install-plugin&plugin=' . self::PLUGIN_SLUG ), 'install-plugin_' . self::PLUGIN_SLUG ),
            /* translators: %s: MetaSlider Downloads, the plugin name */
            'label' => sprintf( __( 'Install %s', 'ml-slider-lightbox' ), self::PLUGIN_NAME ),
        );
    }

    /**
     * Add-menu entry. It opens the settings, or the install popup while MetaSlider Downloads is inactive.
     *
     * @since 2.40.0
     * @return void
     */
    public static function renderMenuItem() {
        ?>
        <li role="none">
            <button type="button" role="menuitem" data-method="ml-downloads">
                <?php echo esc_html( self::PLUGIN_NAME ); ?>
                <span class="ml-gallery-add-menu-new"><?php esc_html_e( 'New', 'ml-slider-lightbox' ); ?></span>
            </button>
        </li>
        <?php
    }

    /**
     * ml_gallery_pro_item_controls: the Configure button on a handle's tile.
     *
     * @since 2.40.0
     * @param array $item       Editor item.
     * @param int   $gallery_id Gallery id.
     * @return void
     */
    public static function renderItemControls( $item, $gallery_id = 0 ) {
        $id = is_array( $item ) && isset( $item['key'] ) ? (int) $item['key'] : 0;

        if ( ! self::isHandle( $id ) ) {
            return;
        }

        // The editor is loading afresh, so a draft from an unsaved session is dropped.
        delete_post_meta( $id, self::DRAFT_META );

        // Hidden but kept, so saving the gallery doesn't delete it while Downloads is off.
        if ( ! self::isActive() ) {
            echo '<span class="ml-downloads-inactive" hidden></span>';
            return;
        }

        // Same markup as decorateTile() in ml-gallery-downloads.js.
        printf(
            '<span class="ml-downloads-controls"><button type="button" class="ml-downloads-edit" data-ml-downloads="%1$s"><span class="dashicons dashicons-admin-generic" aria-hidden="true"></span>%2$s</button></span>',
            esc_attr( (string) wp_json_encode( self::editorState( $id ), JSON_HEX_QUOT | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS ) ),
            esc_html__( 'Configure', 'ml-slider-lightbox' )
        );
    }

    /**
     * Whether this is the gallery editor screen.
     *
     * @since 2.40.0
     * @return bool
     */
    private static function isEditorScreen() {
        $page = isset( $_GET['page'] ) ? sanitize_key( wp_unslash( $_GET['page'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- screen detection only

        return 'ml-gallery-editor' === $page;
    }

    /**
     * Select2 and the item's script on the gallery editor.
     *
     * @since 2.40.0
     * @return void
     */
    public static function enqueueEditorAssets() {
        if ( ! self::isEditorScreen() ) {
            return;
        }

        $url  = ML_SLIDER_LIGHTBOX_URL;
        $path = ML_SLIDER_LIGHTBOX_PATH;
        $ver  = defined( 'ML_SLIDER_LIGHTBOX_VERSION' ) ? ML_SLIDER_LIGHTBOX_VERSION : false;

        wp_enqueue_style( 'ml-select2-style', $url . 'assets/css/select2.min.css', array(), '4.1.0' );
        wp_enqueue_script( 'ml-select2', $url . 'assets/js/select2.min.js', array( 'jquery' ), '4.1.0', true );
        wp_enqueue_script(
            'ml-gallery-downloads',
            $url . 'assets/js/ml-gallery-downloads.js',
            array( 'jquery', 'ml-select2', 'ml-gallery-admin' ),
            filemtime( $path . 'assets/js/ml-gallery-downloads.js' ) ?: $ver,
            true
        );
        wp_localize_script( 'ml-gallery-downloads', 'mlGalleryDownloads', self::editorStrings() );
    }

    /**
     * The settings modal, printed once on the gallery editor.
     *
     * @since 2.40.0
     * @return void
     */
    public static function renderModal() {
        if ( ! self::isEditorScreen() ) {
            return;
        }

        if ( ! self::isActive() ) {
            self::renderInstallModal();
            return;
        }

        $orderby = array(
            'date'       => __( 'Publish Date', 'ml-slider-lightbox' ),
            'ID'         => __( 'File ID', 'ml-slider-lightbox' ),
            'author'     => __( 'Author', 'ml-slider-lightbox' ),
            'title'      => __( 'File Title', 'ml-slider-lightbox' ),
            'name'       => __( 'File Slug', 'ml-slider-lightbox' ),
            'modified'   => __( 'Modified Date', 'ml-slider-lightbox' ),
            'rand'       => __( 'Random', 'ml-slider-lightbox' ),
        );
        ?>
        <div id="ml-downloads-modal" role="dialog" aria-modal="true" aria-labelledby="ml-downloads-title">
            <div id="ml-downloads-overlay" aria-hidden="true"></div>
            <div id="ml-downloads-inner">
                <div class="ml-downloads-header">
                    <h2 id="ml-downloads-title"><?php echo esc_html( self::PLUGIN_NAME ); ?></h2>
                    <button type="button" id="ml-downloads-close" aria-label="<?php esc_attr_e( 'Close', 'ml-slider-lightbox' ); ?>">&times;</button>
                </div>
                <div class="ml-downloads-body">
                    <div class="ml-downloads-row">
                        <label for="ml-downloads-source"><?php esc_html_e( 'Source files', 'ml-slider-lightbox' ); ?></label>
                        <select id="ml-downloads-source">
                            <option value="taxonomies"><?php esc_html_e( 'Filter by categories and tags', 'ml-slider-lightbox' ); ?></option>
                            <option value="selected"><?php esc_html_e( 'Filter by files', 'ml-slider-lightbox' ); ?></option>
                        </select>
                    </div>

                    <div class="ml-downloads-panel" data-source="selected">
                        <label for="ml-downloads-files"><?php esc_html_e( 'Files', 'ml-slider-lightbox' ); ?></label>
                        <select id="ml-downloads-files" class="ml-downloads-select" multiple="multiple"></select>
                    </div>

                    <div class="ml-downloads-panel" data-source="taxonomies">
                        <p class="description"><?php esc_html_e( 'All files are included unless you pick terms below.', 'ml-slider-lightbox' ); ?></p>
                        <?php foreach ( self::filterTaxonomies() as $taxonomy ) : ?>
                            <?php self::renderTermSelect( $taxonomy ); ?>
                        <?php endforeach; ?>
                    </div>

                    <div class="ml-downloads-row">
                        <label for="ml-downloads-orderby"><?php esc_html_e( 'Order by', 'ml-slider-lightbox' ); ?></label>
                        <select id="ml-downloads-orderby">
                            <?php foreach ( $orderby as $value => $label ) : ?>
                                <option value="<?php echo esc_attr( $value ); ?>"><?php echo esc_html( $label ); ?></option>
                            <?php endforeach; ?>
                        </select>
                        <select id="ml-downloads-order" aria-label="<?php esc_attr_e( 'Direction', 'ml-slider-lightbox' ); ?>">
                            <option value="DESC"><?php esc_html_e( 'Descending', 'ml-slider-lightbox' ); ?></option>
                            <option value="ASC"><?php esc_html_e( 'Ascending', 'ml-slider-lightbox' ); ?></option>
                        </select>
                    </div>

                    <div class="ml-downloads-row ml-downloads-limit">
                        <label for="ml-downloads-limit"><?php esc_html_e( 'Number of files', 'ml-slider-lightbox' ); ?></label>
                        <input type="number" id="ml-downloads-limit" min="1" max="<?php echo (int) self::MAX_LIMIT; ?>">
                    </div>

                    <p id="ml-downloads-status" role="status" aria-live="polite"></p>
                </div>
                <div class="ml-downloads-footer">
                    <button type="button" id="ml-downloads-cancel" class="button"><?php esc_html_e( 'Cancel', 'ml-slider-lightbox' ); ?></button>
                    <button type="button" id="ml-downloads-save" class="button button-primary"><?php esc_html_e( 'Add Files', 'ml-slider-lightbox' ); ?></button>
                </div>
            </div>
        </div>
        <?php
    }

    /**
     * The popup the Add-menu entry opens while MetaSlider Downloads is inactive.
     *
     * @since 2.40.0
     * @return void
     */
    private static function renderInstallModal() {
        $action = self::installAction();
        ?>
        <div id="ml-downloads-modal" class="ml-downloads-modal--install" role="dialog" aria-modal="true" aria-labelledby="ml-downloads-title">
            <div id="ml-downloads-overlay" aria-hidden="true"></div>
            <div id="ml-downloads-inner" tabindex="-1">
                <div class="ml-downloads-header">
                    <h2 id="ml-downloads-title"><?php echo esc_html( self::PLUGIN_NAME ); ?></h2>
                    <button type="button" id="ml-downloads-close" aria-label="<?php esc_attr_e( 'Close', 'ml-slider-lightbox' ); ?>">&times;</button>
                </div>
                <div class="ml-downloads-body">
                    <img class="ml-downloads-banner" src="<?php echo esc_url( ML_SLIDER_LIGHTBOX_URL . 'assets/images/downloads-banner.jpg' ); ?>" alt="" width="1134" height="449">
                    <?php /* translators: %s: MetaSlider Downloads, the plugin name */ ?>
                    <h3><?php echo esc_html( sprintf( __( 'Add your %s files to galleries', 'ml-slider-lightbox' ), self::PLUGIN_NAME ) ); ?></h3>
                    <?php /* translators: %s: MetaSlider Downloads, the plugin name */ ?>
                    <p><?php echo esc_html( sprintf( __( '%s lets you share files from your WordPress site and see how many times each file is downloaded.', 'ml-slider-lightbox' ), self::PLUGIN_NAME ) ); ?></p>
                    <ul class="ml-downloads-features">
                        <?php /* translators: %1$s, %2$s, %3$s: Dropbox, Google Drive and OneDrive, service names */ ?>
                        <li><?php echo esc_html( sprintf( __( 'Share files from your Media Library, a link, %1$s, %2$s or %3$s', 'ml-slider-lightbox' ), 'Dropbox', 'Google Drive', 'OneDrive' ) ); ?></li>
                        <li><?php esc_html_e( 'Count every download and see reports', 'ml-slider-lightbox' ); ?></li>
                        <li><?php esc_html_e( 'Protect files with a password, a login or terms to accept', 'ml-slider-lightbox' ); ?></li>
                        <li><?php esc_html_e( 'Sort files into categories and tags', 'ml-slider-lightbox' ); ?></li>
                        <li><?php esc_html_e( 'Show files with blocks and shortcodes', 'ml-slider-lightbox' ); ?></li>
                    </ul>
                    <?php if ( ! $action ) : ?>
                        <?php /* translators: %s: MetaSlider Downloads, the plugin name */ ?>
                        <p><?php echo esc_html( sprintf( __( 'Ask your site admin to install %s.', 'ml-slider-lightbox' ), self::PLUGIN_NAME ) ); ?></p>
                    <?php endif; ?>
                </div>
                <div class="ml-downloads-footer">
                    <button type="button" id="ml-downloads-cancel" class="button"><?php esc_html_e( 'Cancel', 'ml-slider-lightbox' ); ?></button>
                    <?php if ( $action ) : ?>
                        <a id="ml-downloads-install" class="button button-primary" href="<?php echo esc_url( $action['url'] ); ?>"><?php echo esc_html( $action['label'] ); ?></a>
                    <?php endif; ?>
                </div>
            </div>
        </div>
        <?php
    }

    /**
     * One taxonomy's terms as a multi-select; skipped when it has none.
     *
     * @since 2.40.0
     * @param \WP_Taxonomy $taxonomy Taxonomy.
     * @return void
     */
    private static function renderTermSelect( $taxonomy ) {
        $terms = get_terms(
            array(
                'taxonomy'   => $taxonomy->name,
                'hide_empty' => false,
                'number'     => 200,
                'orderby'    => 'name',
            )
        );

        if ( is_wp_error( $terms ) || ! $terms ) {
            return;
        }
        ?>
        <div class="ml-downloads-row">
            <label for="ml-downloads-tax-<?php echo esc_attr( $taxonomy->name ); ?>"><?php echo esc_html( $taxonomy->label ); ?></label>
            <select id="ml-downloads-tax-<?php echo esc_attr( $taxonomy->name ); ?>" class="ml-downloads-terms ml-downloads-select" data-taxonomy="<?php echo esc_attr( $taxonomy->name ); ?>" multiple="multiple">
                <?php foreach ( $terms as $term ) : ?>
                    <option value="<?php echo (int) $term->term_id; ?>"><?php echo esc_html( $term->name ); ?></option>
                <?php endforeach; ?>
            </select>
        </div>
        <?php
    }

    /**
     * Strings and nonce for the editor script.
     *
     * @since 2.40.0
     * @return array
     */
    public static function editorStrings() {
        return array(
            'active'        => self::isActive(),
            'nonce'         => wp_create_nonce( 'ml_gallery_downloads' ),
            'add'           => __( 'Add Files', 'ml-slider-lightbox' ),
            'update'        => __( 'Update Files', 'ml-slider-lightbox' ),
            'saving'        => __( 'Saving…', 'ml-slider-lightbox' ),
            'pick'          => __( 'Pick at least one file.', 'ml-slider-lightbox' ),
            'failed'        => __( 'Could not save these files.', 'ml-slider-lightbox' ),
            'edit'          => __( 'Configure', 'ml-slider-lightbox' ),
            'caption'       => self::DEFAULT_CAPTION,
            'searchFiles'   => __( 'Search files…', 'ml-slider-lightbox' ),
            'pickTerms'     => __( 'Any', 'ml-slider-lightbox' ),
            'inputTooShort' => __( 'Type 2 or more characters', 'ml-slider-lightbox' ),
            'insertTag'     => __( 'Insert file details…', 'ml-slider-lightbox' ),
            'tags'          => array_map(
                function ( $label, $tag ) {
                    return array( 'label' => $label, 'tag' => $tag );
                },
                array_keys( self::templateTags() ),
                array_values( self::templateTags() )
            ),
        );
    }
}
