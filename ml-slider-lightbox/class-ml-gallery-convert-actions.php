<?php
namespace MetaSlider\Lightbox;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

/**
 * "Convert to ..." buttons in the gallery editor that send a gallery to another MetaSlider plugin.
 *
 * The other plugin does the conversion. When it is missing or inactive, the button opens a
 * dialog that offers to install or activate it instead.
 *
 * @package MetaSlider\Lightbox
 * @since   2.40.0
 */
class MetaSliderLightboxConvertActions {

    /**
     * How the "Convert to Slideshow" button should behave for a gallery.
     *
     * @param int $gallery_id Gallery post ID.
     * @return array|null `prompt` for the dialog: a confirmation when MetaSlider can convert, else an
     *                    Install or Activate offer. Null when the installed MetaSlider is too old to convert.
     */
    public static function slideshow( $gallery_id ) {
        if ( class_exists( '\MetaSliderPlugin' ) ) {
            // MetaSlider 3.116.0 added the converter
            if ( class_exists( '\MetaSlider_Convert_Gallery' ) && method_exists( '\MetaSlider_Convert_Gallery', 'url' ) ) {
                return array(
                    'prompt' => array(
                        'message' => __( 'This creates a new slideshow from the saved gallery. The gallery is not changed.', 'ml-slider-lightbox' ),
                        'url'     => \MetaSlider_Convert_Gallery::url( $gallery_id ),
                        'label'   => __( 'Convert to Slideshow', 'ml-slider-lightbox' ),
                        'new_tab' => true,
                    ),
                );
            }
            return null;
        }

        return array(
            'prompt' => self::installPrompt(
                'ml-slider',
                'ml-slider/ml-slider.php',
                __( 'Install MetaSlider Slideshow to turn this gallery into a slideshow.', 'ml-slider-lightbox' ),
                __( 'Activate MetaSlider Slideshow to turn this gallery into a slideshow.', 'ml-slider-lightbox' ),
                __( 'Install MetaSlider Slideshow', 'ml-slider-lightbox' ),
                __( 'Activate MetaSlider Slideshow', 'ml-slider-lightbox' )
            ),
        );
    }

    /**
     * How the "Convert to File Download" button should behave for a gallery.
     *
     * @since 2.40.0
     * @param int $gallery_id Gallery post ID.
     * @return array `prompt` for the dialog: a confirmation when MetaSlider Downloads can convert, else an
     *               Install, Activate or Update offer, or why the server can't make zip files.
     */
    public static function downloads( $gallery_id ) {
        if ( class_exists( '\MetaSlider_Downloads_Download_Manager' ) ) {
            // MetaSlider Downloads 1.2.0 added the converter
            if ( ! class_exists( '\MetaSlider_Downloads_Convert' ) || ! method_exists( '\MetaSlider_Downloads_Convert', 'url' ) ) {
                return array(
                    'prompt' => array(
                        'message' => __( 'Update MetaSlider Downloads to turn this gallery into a file download.', 'ml-slider-lightbox' ),
                        'url'     => current_user_can( 'update_plugins' ) ? self_admin_url( 'plugins.php?plugin_status=upgrade' ) : '',
                        'label'   => __( 'Update MetaSlider Downloads', 'ml-slider-lightbox' ),
                    ),
                );
            }

            if ( method_exists( '\MetaSlider_Downloads_Convert', 'can_zip' ) && ! \MetaSlider_Downloads_Convert::can_zip() ) {
                return array(
                    'prompt' => array(
                        'message' => __( 'Your server does not support zip files, so this gallery can\'t be turned into a file download. Ask your host to turn on the PHP Zip extension.', 'ml-slider-lightbox' ),
                        'url'     => '',
                        'label'   => '',
                        'help'    => '',
                    ),
                );
            }

            return array(
                'prompt' => array(
                    'message' => __( 'This puts the images and videos of the saved gallery in a zip file and creates a new file download for it. Items without a file, such as YouTube videos, are skipped. The gallery is not changed.', 'ml-slider-lightbox' ),
                    'url'     => \MetaSlider_Downloads_Convert::url( 'gallery', $gallery_id ),
                    'label'   => __( 'Convert to File Download', 'ml-slider-lightbox' ),
                    'new_tab' => true,
                ),
            );
        }

        return array(
            'prompt' => self::installPrompt(
                'metaslider-downloads',
                'metaslider-downloads/metaslider-downloads.php',
                __( 'Install MetaSlider Downloads to turn this gallery into a file download.', 'ml-slider-lightbox' ),
                __( 'Activate MetaSlider Downloads to turn this gallery into a file download.', 'ml-slider-lightbox' ),
                __( 'Install MetaSlider Downloads', 'ml-slider-lightbox' ),
                __( 'Activate MetaSlider Downloads', 'ml-slider-lightbox' )
            ),
        );
    }

    /**
     * Message and Install or Activate link for a plugin that isn't active.
     *
     * @param string $slug             WordPress.org plugin slug.
     * @param string $file             Plugin file, relative to the plugins folder.
     * @param string $install_message  Shown when the plugin isn't installed.
     * @param string $activate_message Shown when it is installed but inactive.
     * @param string $install_label    Install button text.
     * @param string $activate_label   Activate button text.
     * @return array{message:string,url:string,label:string} `url` is empty when the user can't do it.
     */
    public static function installPrompt( $slug, $file, $install_message, $activate_message, $install_label, $activate_label ) {
        if ( ! function_exists( 'get_plugins' ) ) {
            require_once ABSPATH . 'wp-admin/includes/plugin.php';
        }

        $plugins = get_plugins();
        if ( isset( $plugins[ $file ] ) ) {
            $can = current_user_can( 'activate_plugins' );
            return array(
                'message' => $activate_message,
                'url'     => $can ? wp_nonce_url( admin_url( 'plugins.php?action=activate&plugin=' . rawurlencode( $file ) ), 'activate-plugin_' . $file ) : '',
                'label'   => $activate_label,
            );
        }

        $can = current_user_can( 'install_plugins' );
        return array(
            'message' => $install_message,
            'url'     => $can ? wp_nonce_url( self_admin_url( 'update.php?action=install-plugin&plugin=' . rawurlencode( $slug ) ), 'install-plugin_' . $slug ) : '',
            'label'   => $install_label,
        );
    }

    /**
     * Print the "Convert to..." toolbar button and its menu, one item per option that has a state.
     *
     * @since 2.40.0
     * @param array[] $options Each: `state` (from slideshow() or downloads()), `label`, `modal_id`, `icon` (static SVG).
     * @return void
     */
    public static function renderMenu( array $options ) {
        $options = array_filter(
            $options,
            function ( $option ) {
                return ! empty( $option['state'] );
            }
        );
        if ( empty( $options ) ) {
            return;
        }

        $icon = '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true" focusable="false"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" /></svg>';
        ?>
        <div class="ml-convert-menu">
            <button type="button" id="ml-convert-menu-toggle" class="ml-gallery-toolbar-btn" aria-haspopup="true" aria-expanded="false" aria-controls="ml-convert-menu">
                <?php echo $icon; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Static SVG markup. ?>
                <span><?php esc_html_e( 'Convert to...', 'ml-slider-lightbox' ); ?></span>
            </button>
            <div id="ml-convert-menu" class="ml-convert-menu-list" role="menu" aria-labelledby="ml-convert-menu-toggle" hidden>
                <?php foreach ( $options as $option ) : ?>
                    <button type="button" role="menuitem" class="ml-convert-menu-item" data-ml-convert-modal="<?php echo esc_attr( $option['modal_id'] ); ?>" aria-haspopup="dialog">
                        <?php echo $option['icon']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Static SVG markup. ?>
                        <span><?php echo esc_html( $option['label'] ); ?></span>
                    </button>
                <?php endforeach; ?>
            </div>
        </div>
        <span class="ml-gallery-toolbar-sep"></span>
        <?php
    }

    /**
     * Print the dialog: a confirmation, or an Install or Activate offer.
     *
     * @param array|null $state    Result of slideshow() or downloads().
     * @param string     $modal_id Dialog ID.
     * @param string     $title    Dialog title.
     * @return void
     */
    public static function renderModal( $state, $modal_id, $title ) {
        if ( empty( $state['prompt'] ) ) {
            return;
        }
        $prompt = $state['prompt'];
        ?>
        <div id="<?php echo esc_attr( $modal_id ); ?>" class="ml-convert-modal" role="dialog" aria-modal="true" aria-labelledby="<?php echo esc_attr( $modal_id ); ?>-title">
            <div class="ml-convert-overlay" data-ml-convert-close aria-hidden="true"></div>
            <div class="ml-convert-modal-inner">
                <div class="ml-convert-modal-header">
                    <h2 id="<?php echo esc_attr( $modal_id ); ?>-title"><?php echo esc_html( $title ); ?></h2>
                    <button type="button" class="ml-convert-close" data-ml-convert-close aria-label="<?php esc_attr_e( 'Close', 'ml-slider-lightbox' ); ?>">&times;</button>
                </div>
                <div class="ml-convert-modal-body">
                    <p><?php echo esc_html( $prompt['message'] ); ?></p>
                    <?php if ( '' === $prompt['url'] && ! isset( $prompt['help'] ) ) : ?>
                        <p><?php esc_html_e( 'Ask a site administrator to do this for you.', 'ml-slider-lightbox' ); ?></p>
                    <?php endif; ?>
                </div>
                <div class="ml-convert-modal-footer">
                    <button type="button" class="button" data-ml-convert-close><?php esc_html_e( 'Cancel', 'ml-slider-lightbox' ); ?></button>
                    <?php if ( '' !== $prompt['url'] ) : ?>
                        <?php if ( ! empty( $prompt['new_tab'] ) ) : ?>
                            <a href="<?php echo esc_url( $prompt['url'] ); ?>" class="button button-primary" target="_blank" rel="noopener" data-ml-convert-close><?php echo esc_html( $prompt['label'] ); ?><span class="screen-reader-text"> <?php esc_html_e( '(opens in a new tab)', 'ml-slider-lightbox' ); ?></span></a>
                        <?php else : ?>
                            <a href="<?php echo esc_url( $prompt['url'] ); ?>" class="button button-primary"><?php echo esc_html( $prompt['label'] ); ?></a>
                        <?php endif; ?>
                    <?php endif; ?>
                </div>
            </div>
        </div>
        <?php
    }
}
