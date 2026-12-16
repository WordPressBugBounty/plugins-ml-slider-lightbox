<?php
/**
 * "Import from another gallery plugin" feature for MetaSlider Gallery.
 *
 * Discovers galleries created by FooGallery, Envira, Modula, Robo, WordPress
 * core gallery blocks, NextGEN and 10Web Photo Gallery, and imports
 * them into MetaSlider Gallery via ML_Gallery::createGalleryFromImages().
 *
 * @package MetaSlider\Lightbox
 */

namespace MetaSlider\Lightbox;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

/**
 * Import galleries from other gallery plugins.
 *
 * @since 2.40.0
 */
class ML_Gallery_Import {

    const PAGE_SLUG = 'ml-gallery-import';

    /**
     * Post meta on an imported gallery: "<source id>:<source gallery id>".
     *
     * @since 2.40.0
     */
    const IMPORTED_FROM_META = '_ml_gallery_imported_from';

    /**
     * Post meta on a gallery made by "Convert to MetaSlider Gallery" until a saved post uses it.
     *
     * @since 2.40.0
     */
    const CONVERT_PENDING_META = '_ml_gallery_convert_pending';

    /**
     * Cron hook that trashes a converted gallery no saved post ended up using.
     *
     * @since 2.40.0
     */
    const CONVERT_CLEANUP_HOOK = 'ml_gallery_convert_cleanup';

    /**
     * The ML_Gallery instance (used to create galleries).
     *
     * @var ML_Gallery
     */
    private $gallery;

    /**
     * Cached source instances.
     *
     * @var ML_Gallery_Import_Source[]|null
     */
    private $sources = null;

    /**
     * The import page's hook suffix (from add_submenu_page).
     *
     * @var string
     */
    private $page_hook = '';

    /**
     * @since 2.40.0
     *
     * @param ML_Gallery $gallery The gallery CRUD instance.
     */
    public function __construct( $gallery ) {
        $this->gallery = $gallery;

        require_once __DIR__ . '/class-ml-gallery-import-source.php';
        foreach ( array( 'foogallery', 'envira', 'modula', 'robo', 'core', 'nextgen', 'photo' ) as $slug ) {
            require_once __DIR__ . '/sources/class-ml-gallery-import-' . $slug . '.php';
        }

        add_action( 'admin_menu', array( $this, 'register_page' ), 20 );
        add_action( 'admin_enqueue_scripts', array( $this, 'enqueue_assets' ) );
        add_action( 'all_admin_notices', array( $this, 'render_header' ) );
        add_filter( 'admin_body_class', array( $this, 'body_class' ) );
        add_action( 'wp_ajax_ml_gallery_plugin_import', array( $this, 'ajax_import' ) );

        // "Convert to MetaSlider Gallery" on core Gallery blocks.
        add_action( 'rest_api_init', array( $this, 'register_convert_route' ) );
        add_action( 'enqueue_block_editor_assets', array( $this, 'enqueue_block_editor' ) );
        add_action( 'save_post', array( $this, 'confirm_converted_galleries' ), 10, 2 );
        add_action( self::CONVERT_CLEANUP_HOOK, array( $this, 'cleanup_converted_gallery' ) );
    }

    /**
     * All known import sources.
     *
     * @since 2.40.0
     *
     * @return ML_Gallery_Import_Source[]
     */
    public function sources() {
        if ( null === $this->sources ) {
            $sources = array(
                new ML_Gallery_Import_FooGallery(),
                new ML_Gallery_Import_Envira(),
                new ML_Gallery_Import_Modula(),
                new ML_Gallery_Import_Robo(),
                new ML_Gallery_Import_Core(),
                new ML_Gallery_Import_Nextgen(),
                new ML_Gallery_Import_Photo(),
            );
            /**
             * Filter the registered gallery import sources.
             *
             * @param ML_Gallery_Import_Source[] $sources
             */
            $this->sources = apply_filters( 'ml_gallery_import_sources', $sources );
        }
        return $this->sources;
    }

    /**
     * Only the sources whose plugin is installed and whose data is present on this site.
     *
     * @since 2.40.0
     *
     * @return ML_Gallery_Import_Source[]
     */
    public function detected_sources() {
        return array_values( array_filter(
            $this->sources(),
            function ( $source ) {
                return $source instanceof ML_Gallery_Import_Source && $source->is_installed() && $source->detect();
            }
        ) );
    }

    /**
     * Whether at least one supported source plugin is installed with data (short-circuits).
     *
     * @since 2.40.0
     *
     * @return bool
     */
    public function has_detected_sources() {
        foreach ( $this->sources() as $source ) {
            if ( $source instanceof ML_Gallery_Import_Source && $source->is_installed() && $source->detect() ) {
                return true;
            }
        }
        return false;
    }

    /**
     * Look up a source by its id.
     *
     * @since 2.40.0
     *
     * @param string $id Source id.
     * @return ML_Gallery_Import_Source|null
     */
    public function get_source( $id ) {
        foreach ( $this->sources() as $source ) {
            if ( $source->id() === $id ) {
                return $source;
            }
        }
        return null;
    }

    /**
     * Register the Import submenu (only when a supported source is present),
     * directly above the "Upgrade to Pro" item.
     *
     * @since 2.40.0
     *
     * @return void
     */
    public function register_page() {
        if ( ! $this->has_detected_sources() ) {
            return;
        }
        $this->page_hook = (string) add_submenu_page(
            'metaslider-lightbox',
            __( 'Import Galleries', 'ml-slider-lightbox' ),
            esc_html__( 'Import', 'ml-slider-lightbox' )
                . ' <span class="ml-menu-new" style="display: inline-block; margin-left: 4px; padding: 0 6px; border-radius: 9px; background: #d63638; color: #fff; font-size: 9px; line-height: 17px; font-weight: 600; vertical-align: top;">'
                . esc_html__( 'New', 'ml-slider-lightbox' ) . '</span>',
            'manage_options',
            self::PAGE_SLUG,
            array( $this, 'render_page' ),
            $this->upgrade_menu_position()
        );
    }

    /**
     * The position of the "Upgrade to Pro" submenu item, so Import goes right above it.
     *
     * @since 2.40.0
     *
     * @return int|null Zero-based position, or null to append at the end.
     */
    private function upgrade_menu_position() {
        global $submenu;
        if ( empty( $submenu['metaslider-lightbox'] ) || ! is_array( $submenu['metaslider-lightbox'] ) ) {
            return null;
        }
        $position = 0;
        foreach ( $submenu['metaslider-lightbox'] as $item ) {
            if ( isset( $item[2] ) && 'metaslider-lightbox-upgrade' === $item[2] ) {
                return $position;
            }
            ++$position;
        }
        return null;
    }

    /**
     * Whether the current admin request is the Import page.
     *
     * @since 2.40.0
     *
     * @return bool
     */
    private function is_import_page() {
        // phpcs:ignore WordPress.Security.NonceVerification.Recommended
        return isset( $_GET['page'] ) && self::PAGE_SLUG === sanitize_key( wp_unslash( $_GET['page'] ) );
    }

    /**
     * Enqueue the import screen's assets.
     *
     * @since 2.40.0
     *
     * @return void
     */
    public function enqueue_assets( $hook = '' ) {
        // Match by the page's own hook suffix or the request's page slug.
        if ( ( '' === $this->page_hook || $hook !== $this->page_hook ) && ! $this->is_import_page() ) {
            return;
        }
        $css_path = ML_SLIDER_LIGHTBOX_PATH . 'assets/css/import.css';
        $js_path  = ML_SLIDER_LIGHTBOX_PATH . 'assets/js/import.js';
        wp_enqueue_style( 'ml-gallery-admin', ML_SLIDER_LIGHTBOX_URL . 'assets/css/ml-gallery-admin.css', array(), ML_SLIDER_LIGHTBOX_VERSION );
        wp_enqueue_style( 'ml-gallery-import', ML_SLIDER_LIGHTBOX_URL . 'assets/css/import.css', array( 'ml-gallery-admin' ), file_exists( $css_path ) ? filemtime( $css_path ) : false );
        wp_enqueue_script( 'ml-gallery-import', ML_SLIDER_LIGHTBOX_URL . 'assets/js/import.js', array( 'jquery' ), file_exists( $js_path ) ? filemtime( $js_path ) : false, true );
        wp_localize_script( 'ml-gallery-import', 'mlGalleryImport', array(
            'ajaxurl' => admin_url( 'admin-ajax.php' ),
            'nonce'   => wp_create_nonce( 'ml_gallery_import' ),
            'strings' => array(
                'importing' => __( 'Importing…', 'ml-slider-lightbox' ),
                'done'      => __( 'Imported', 'ml-slider-lightbox' ),
                'failed'    => __( 'Import failed', 'ml-slider-lightbox' ),
                'edit'      => __( 'Edit', 'ml-slider-lightbox' ),
                /* translators: %s: gallery title */
                'success'   => __( 'Congratulations! Your import is finished. "%s" is now a MetaSlider Gallery.', 'ml-slider-lightbox' ),
                'edit_new'  => __( 'Edit your new gallery', 'ml-slider-lightbox' ),
                'dismiss'   => __( 'Dismiss this notice.', 'ml-slider-lightbox' ),
                'confirm'   => __( 'Import this gallery into MetaSlider Gallery?', 'ml-slider-lightbox' ),
            ),
        ) );
    }

    /**
     * Print the MetaSlider Gallery header above the admin notices on the Import page.
     *
     * @since 2.40.0
     *
     * @return void
     */
    public function render_header() {
        if ( $this->is_import_page() && method_exists( $this->gallery, 'renderHeader' ) ) {
            $this->gallery->renderHeader();
        }
    }

    /**
     * Mark the Import page's body so its styles stay scoped to it.
     *
     * @since 2.40.0
     *
     * @param string $classes Space-separated body classes.
     * @return string
     */
    public function body_class( $classes ) {
        return $this->is_import_page() ? $classes . ' ml-gallery-import-page' : $classes;
    }

    /**
     * Render the Import admin page.
     *
     * @since 2.40.0
     *
     * @return void
     */
    public function render_page() {
        if ( ! current_user_can( 'manage_options' ) ) {
            return;
        }
        ?>
        <div class="ml-gallery-import-screen" id="ml-gallery-import-screen">
            <div class="wrap">
                <h1 class="wp-heading-inline">
                    <?php esc_html_e( 'Import from other gallery plugins', 'ml-slider-lightbox' ); ?>
                    <span class="ml-gallery-import-beta"><?php esc_html_e( '(Beta)', 'ml-slider-lightbox' ); ?></span>
                </h1>
                <hr class="wp-header-end">
            </div>
            <div class="ml-gallery-import-notices" aria-live="polite"></div>
            <div class="ml-gallery-import-card">
                <h2 class="ml-gallery-import-heading"><?php esc_html_e( 'Galleries found on this site', 'ml-slider-lightbox' ); ?></h2>
                <p><?php esc_html_e( 'Bring galleries from other gallery plugins into MetaSlider Gallery. Click Import to copy a gallery and its images into MetaSlider Gallery. The original stays untouched.', 'ml-slider-lightbox' ); ?></p>
                <p class="ml-gallery-import-supported">
                    <?php
                    /* translators: %s: list of gallery plugin names. */
                    echo esc_html( sprintf( __( 'Supported plugins: %s.', 'ml-slider-lightbox' ), wp_sprintf( '%l', $this->source_labels() ) ) );
                    ?>
                </p>
                <p class="ml-gallery-import-note"><?php esc_html_e( 'Images already in the Media Library are reused. Images from NextGEN Gallery and Photo Gallery by 10Web are copied into the Media Library.', 'ml-slider-lightbox' ); ?></p>
                <?php $this->render_sources(); ?>
                <p class="ml-gallery-import-support">
                    <?php esc_html_e( 'Problem with an import?', 'ml-slider-lightbox' ); ?>
                    <a class="ml-gallery-import-support__link" href="https://www.metaslider.com/support/" target="_blank" rel="noopener">
                        <?php esc_html_e( 'Contact support', 'ml-slider-lightbox' ); ?>
                        <span class="dashicons dashicons-external" aria-hidden="true"></span>
                    </a>
                </p>
            </div>
        </div>
        <?php
    }

    /**
     * Names of every supported source plugin, active or not.
     *
     * @since 2.40.0
     *
     * @return string[]
     */
    private function source_labels() {
        $labels = array();
        foreach ( $this->sources() as $source ) {
            if ( $source instanceof ML_Gallery_Import_Source ) {
                $labels[] = $source->label();
            }
        }
        return $labels;
    }

    /**
     * Render the detected sources and their importable galleries.
     *
     * @since 2.40.0
     *
     * @return void
     */
    private function render_sources() {
        $detected = $this->detected_sources();
        if ( empty( $detected ) ) {
            echo '<div class="ml-gallery-import-empty"><p>' . esc_html__( 'No supported gallery plugins were detected on this site.', 'ml-slider-lightbox' ) . '</p></div>';
            return;
        }

        $imported = $this->imported_galleries();

        foreach ( $detected as $source ) {
            $active    = $source->is_active();
            $galleries = $active ? $source->get_galleries() : array();
            ?>
            <div class="ml-gallery-import-source" data-source="<?php echo esc_attr( $source->id() ); ?>">
                <h2 class="ml-gallery-import-source__title"><?php echo esc_html( $source->label() ); ?></h2>
                <?php if ( ! $active ) : ?>
                    <p class="ml-gallery-import-source__inactive"><?php echo esc_html( $source->inactive_message() ); ?></p>
                <?php elseif ( empty( $galleries ) ) : ?>
                    <p class="ml-gallery-import-source__empty"><?php esc_html_e( 'No galleries found.', 'ml-slider-lightbox' ); ?></p>
                <?php else : ?>
                    <table class="widefat striped ml-gallery-import-table">
                        <thead>
                            <tr>
                                <th scope="col"><?php esc_html_e( 'Gallery', 'ml-slider-lightbox' ); ?></th>
                                <th scope="col" class="ml-gallery-import-col-count"><?php esc_html_e( 'Images', 'ml-slider-lightbox' ); ?></th>
                                <th scope="col" class="ml-gallery-import-col-action"><span class="screen-reader-text"><?php esc_html_e( 'Action', 'ml-slider-lightbox' ); ?></span></th>
                            </tr>
                        </thead>
                        <tbody>
                            <?php foreach ( $galleries as $item ) : ?>
                                <?php
                                $title       = '' !== $item['title'] ? $item['title'] : __( '(untitled)', 'ml-slider-lightbox' );
                                $key         = $source->id() . ':' . $item['id'];
                                $imported_id = isset( $imported[ $key ] ) ? $imported[ $key ] : 0;
                                ?>
                                <tr class="ml-gallery-import-row<?php echo $imported_id ? ' is-imported' : ''; ?>"
                                    data-source="<?php echo esc_attr( $source->id() ); ?>"
                                    data-id="<?php echo esc_attr( $item['id'] ); ?>"
                                    data-title="<?php echo esc_attr( $title ); ?>">
                                    <td class="ml-gallery-import-cell-title"><?php echo esc_html( $title ); ?></td>
                                    <td class="ml-gallery-import-col-count"><?php echo esc_html( number_format_i18n( $item['count'] ) ); ?></td>
                                    <td class="ml-gallery-import-col-action">
                                        <div class="ml-gallery-import-actions">
                                            <?php if ( $imported_id ) : ?>
                                                <button type="button" class="button button-primary ml-gallery-import-btn" disabled><?php esc_html_e( 'Imported', 'ml-slider-lightbox' ); ?></button>
                                                <span class="ml-gallery-import-status is-done" aria-live="polite">
                                                    <a class="ml-gallery-import-editlink" href="<?php echo esc_url( $this->edit_url( $imported_id ) ); ?>"><?php esc_html_e( 'Edit', 'ml-slider-lightbox' ); ?></a>
                                                </span>
                                            <?php else : ?>
                                                <button type="button" class="button button-primary ml-gallery-import-btn"<?php disabled( 0, $item['count'] ); ?>><?php esc_html_e( 'Import', 'ml-slider-lightbox' ); ?></button>
                                                <span class="ml-gallery-import-status" aria-live="polite"></span>
                                            <?php endif; ?>
                                        </div>
                                    </td>
                                </tr>
                            <?php endforeach; ?>
                        </tbody>
                    </table>
                <?php endif; ?>
            </div>
            <?php
        }
    }

    /**
     * Galleries already imported, as "<source id>:<source gallery id>" => gallery ID.
     *
     * @since 2.40.0
     *
     * @return array<string,int>
     */
    private function imported_galleries() {
        global $wpdb;
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery
        $rows = $wpdb->get_results(
            $wpdb->prepare(
                "SELECT pm.meta_value, pm.post_id FROM {$wpdb->postmeta} pm
                 INNER JOIN {$wpdb->posts} p ON p.ID = pm.post_id
                 WHERE pm.meta_key = %s AND p.post_type = 'ml_gallery' AND p.post_status = 'publish'",
                self::IMPORTED_FROM_META
            )
        );
        $map = array();
        foreach ( (array) $rows as $row ) {
            $map[ (string) $row->meta_value ] = (int) $row->post_id;
        }
        return $map;
    }

    /**
     * The gallery editor URL for a gallery.
     *
     * @since 2.40.0
     *
     * @param int $gallery_id Gallery post ID.
     * @return string
     */
    private function edit_url( $gallery_id ) {
        return admin_url( 'admin.php?page=ml-gallery-editor&id=' . (int) $gallery_id );
    }

    /**
     * AJAX: import one source gallery into MetaSlider Gallery.
     *
     * @since 2.40.0
     *
     * @return void
     */
    public function ajax_import() {
        if ( ! check_ajax_referer( 'ml_gallery_import', '_wpnonce', false ) || ! current_user_can( 'manage_options' ) ) {
            wp_send_json_error( array( 'message' => __( 'Permission denied.', 'ml-slider-lightbox' ) ), 403 );
        }

        $source_key = isset( $_POST['source'] ) ? sanitize_key( wp_unslash( $_POST['source'] ) ) : '';
        $source_id  = isset( $_POST['source_id'] ) ? sanitize_text_field( wp_unslash( $_POST['source_id'] ) ) : '';
        $title      = isset( $_POST['title'] ) ? sanitize_text_field( wp_unslash( $_POST['title'] ) ) : '';

        $source = $this->get_source( $source_key );
        if ( ! $source || ! $source->is_installed() || ! $source->detect() ) {
            wp_send_json_error( array( 'message' => __( 'Unknown import source.', 'ml-slider-lightbox' ) ), 400 );
        }
        if ( ! $source->is_active() ) {
            wp_send_json_error( array( 'message' => $source->inactive_message() ), 400 );
        }
        $existing = $this->imported_galleries();
        if ( isset( $existing[ $source->id() . ':' . $source_id ] ) ) {
            wp_send_json_error(
                array(
                    'message'  => __( 'This gallery is already imported.', 'ml-slider-lightbox' ),
                    'edit_url' => $this->edit_url( $existing[ $source->id() . ':' . $source_id ] ),
                ),
                409
            );
        }

        if ( '' === $title ) {
            $title = $source->label();
        }

        $ids      = array();
        $captions = array();
        foreach ( $source->get_images( $source_id ) as $image ) {
            $attachment_id = $this->resolve_attachment( $image );
            if ( ! $attachment_id ) {
                continue;
            }
            $ids[] = $attachment_id;
            if ( ! empty( $image['caption'] ) ) {
                $captions[ $attachment_id ] = $image['caption'];
            }
        }

        if ( empty( $ids ) ) {
            wp_send_json_error( array( 'message' => __( 'No importable images were found in this gallery.', 'ml-slider-lightbox' ) ), 400 );
        }

        $gallery_id = $this->gallery->createGalleryFromImages( $ids, $captions, $title );
        if ( is_wp_error( $gallery_id ) ) {
            wp_send_json_error( array( 'message' => $gallery_id->get_error_message() ), 400 );
        }

        // Apply the mapped layout onto the freshly-written default settings.
        $layout   = $source->get_layout( $source_id );
        $settings = get_post_meta( $gallery_id, '_ml_gallery_settings', true );
        if ( is_array( $settings ) ) {
            $settings['layout'] = $layout;
            update_post_meta( $gallery_id, '_ml_gallery_settings', $settings );
        }

        update_post_meta( $gallery_id, self::IMPORTED_FROM_META, $source->id() . ':' . $source_id );

        wp_send_json_success( array(
            'gallery_id' => (int) $gallery_id,
            'edit_url'   => $this->edit_url( $gallery_id ),
            'images'     => count( $ids ),
        ) );
    }

    /* ------------------------------------------------------------------ *
     * "Convert to MetaSlider Gallery" for core Gallery blocks
     * ------------------------------------------------------------------ */

    /**
     * Register the REST route that converts a core gallery block's images.
     *
     * @since 2.40.0
     *
     * @return void
     */
    public function register_convert_route() {
        register_rest_route(
            'ml-slider-lightbox/v1',
            '/gallery/convert',
            array(
                'methods'             => \WP_REST_Server::CREATABLE,
                'callback'            => array( $this, 'rest_convert' ),
                'permission_callback' => function () {
                    return current_user_can( 'manage_options' );
                },
            )
        );
    }

    /**
     * Enqueue the block-editor script that adds the convert button to core/gallery.
     *
     * @since 2.40.0
     *
     * @return void
     */
    public function enqueue_block_editor() {
        $path = ML_SLIDER_LIGHTBOX_PATH . 'assets/js/convert-block.js';
        wp_enqueue_script(
            'ml-gallery-convert-block',
            ML_SLIDER_LIGHTBOX_URL . 'assets/js/convert-block.js',
            array( 'wp-hooks', 'wp-compose', 'wp-element', 'wp-block-editor', 'wp-blocks', 'wp-components', 'wp-data', 'wp-api-fetch', 'wp-i18n' ),
            file_exists( $path ) ? filemtime( $path ) : false,
            true
        );
        wp_localize_script( 'ml-gallery-convert-block', 'mlGalleryConvert', array(
            'restPath' => 'ml-slider-lightbox/v1/gallery/convert',
        ) );
    }

    /**
     * REST: create a MetaSlider Gallery from a core gallery block's images.
     *
     * @since 2.40.0
     *
     * @param \WP_REST_Request $request Request with images/captions/title.
     * @return array|\WP_Error
     */
    public function rest_convert( $request ) {
        $ids = array();
        foreach ( (array) $request->get_param( 'images' ) as $id ) {
            $id = absint( $id );
            if ( $id && wp_get_attachment_url( $id ) ) {
                $ids[] = $id;
            }
        }
        if ( empty( $ids ) ) {
            return new \WP_Error( 'ml_gallery_convert_empty', __( 'No valid images to convert.', 'ml-slider-lightbox' ), array( 'status' => 400 ) );
        }

        $captions = array();
        foreach ( (array) $request->get_param( 'captions' ) as $id => $caption ) {
            $id = absint( $id );
            if ( $id ) {
                $captions[ $id ] = wp_kses_post( (string) $caption );
            }
        }

        $title = sanitize_text_field( (string) $request->get_param( 'title' ) );
        if ( '' === $title ) {
            $title = __( 'Imported gallery', 'ml-slider-lightbox' );
        }

        $gallery_id = $this->gallery->createGalleryFromImages( $ids, $captions, $title );
        if ( is_wp_error( $gallery_id ) ) {
            return $gallery_id;
        }

        // The post isn't saved yet; if it never is, the cleanup event trashes this gallery.
        update_post_meta( (int) $gallery_id, self::CONVERT_PENDING_META, time() );
        wp_schedule_single_event( time() + DAY_IN_SECONDS, self::CONVERT_CLEANUP_HOOK, array( (int) $gallery_id ) );

        return array(
            'gallery_id' => (int) $gallery_id,
            'edit_url'   => admin_url( 'admin.php?page=ml-gallery-editor&id=' . (int) $gallery_id ),
        );
    }

    /**
     * Keep converted galleries that a saved post uses (on save_post).
     *
     * @since 2.40.0
     *
     * @param int      $post_id Saved post ID.
     * @param \WP_Post $post    Saved post.
     * @return void
     */
    public function confirm_converted_galleries( $post_id, $post ) {
        if ( wp_is_post_revision( $post_id ) || ! $post instanceof \WP_Post ) {
            return;
        }
        if ( false === strpos( (string) $post->post_content, 'wp:ml-slider-lightbox/gallery' ) ) {
            return;
        }
        if ( ! preg_match_all( '/"galleryId"\s*:\s*(\d+)/', $post->post_content, $matches ) ) {
            return;
        }
        foreach ( array_unique( array_map( 'absint', $matches[1] ) ) as $gallery_id ) {
            if ( ! $gallery_id || ! get_post_meta( $gallery_id, self::CONVERT_PENDING_META, true ) ) {
                continue;
            }
            delete_post_meta( $gallery_id, self::CONVERT_PENDING_META );
            // Saved after the cleanup already ran: bring the gallery back.
            if ( 'trash' === get_post_status( $gallery_id ) ) {
                wp_untrash_post( $gallery_id );
                wp_publish_post( $gallery_id );
            }
        }
    }

    /**
     * Trash a converted gallery that no saved post uses (on the cleanup cron event).
     *
     * @since 2.40.0
     *
     * @param int $gallery_id Gallery post ID.
     * @return void
     */
    public function cleanup_converted_gallery( $gallery_id ) {
        $gallery_id = absint( $gallery_id );
        if ( $gallery_id && get_post_meta( $gallery_id, self::CONVERT_PENDING_META, true ) ) {
            wp_trash_post( $gallery_id );
        }
    }

    /**
     * Resolve a normalised image to an attachment ID, sideloading if needed.
     *
     * @since 2.40.0
     *
     * @param array $image Normalised image (attachment_id | url + caption/alt).
     * @return int Attachment ID, or 0 on failure.
     */
    private function resolve_attachment( $image ) {
        $attachment_id = isset( $image['attachment_id'] ) ? absint( $image['attachment_id'] ) : 0;
        if ( $attachment_id && wp_get_attachment_url( $attachment_id ) ) {
            return $attachment_id;
        }

        $url = isset( $image['url'] ) ? trim( (string) $image['url'] ) : '';
        if ( '' === $url ) {
            return 0;
        }

        // Reuse an existing library attachment for this URL if there is one.
        $existing = attachment_url_to_postid( $url );
        if ( $existing ) {
            return $existing;
        }

        require_once ABSPATH . 'wp-admin/includes/file.php';
        require_once ABSPATH . 'wp-admin/includes/media.php';
        require_once ABSPATH . 'wp-admin/includes/image.php';

        $tmp = download_url( $url );
        if ( is_wp_error( $tmp ) ) {
            return 0;
        }

        $name = wp_basename( (string) wp_parse_url( $url, PHP_URL_PATH ) );
        $file = array( 'name' => $name ? $name : 'image.jpg', 'tmp_name' => $tmp );

        $attachment_id = media_handle_sideload( $file, 0 );
        if ( is_wp_error( $attachment_id ) ) {
            if ( file_exists( $tmp ) ) {
                wp_delete_file( $tmp );
            }
            return 0;
        }

        if ( ! empty( $image['alt'] ) ) {
            update_post_meta( $attachment_id, '_wp_attachment_image_alt', sanitize_text_field( $image['alt'] ) );
        }

        return (int) $attachment_id;
    }
}
