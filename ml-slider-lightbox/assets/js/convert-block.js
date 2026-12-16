/**
 * MetaSlider Gallery — "Convert to MetaSlider Gallery" for core Gallery blocks.
 *
 * Adds a toolbar button to core/gallery blocks that creates a native
 * ml_gallery from the block's images and replaces the block with a
 * ml-slider-lightbox/gallery block. No build step: uses the wp.* globals.
 */
( function ( wp ) {
    'use strict';

    if ( ! wp || ! wp.hooks || ! wp.element || ! wp.blockEditor || ! wp.components ) {
        return;
    }

    var el          = wp.element.createElement;
    var Fragment    = wp.element.Fragment;
    var __          = wp.i18n.__;
    var BlockControls = wp.blockEditor.BlockControls;
    var ToolbarGroup  = wp.components.ToolbarGroup;
    var ToolbarButton = wp.components.ToolbarButton;
    var cfg         = window.mlGalleryConvert || { restPath: 'ml-slider-lightbox/v1/gallery/convert' };

    function notice( type, message ) {
        if ( wp.data && wp.data.dispatch( 'core/notices' ) ) {
            wp.data.dispatch( 'core/notices' ).createNotice( type, message, { type: 'snackbar', isDismissible: true } );
        }
    }

    /**
     * Collect attachment IDs + captions from a core/gallery block.
     */
    function collect( block ) {
        var images = [];
        var captions = {};
        var inner = ( block && block.innerBlocks ) || [];
        inner.forEach( function ( b ) {
            if ( b.name === 'core/image' && b.attributes && b.attributes.id ) {
                var id = parseInt( b.attributes.id, 10 );
                if ( id ) {
                    images.push( id );
                    if ( b.attributes.caption ) {
                        captions[ id ] = b.attributes.caption;
                    }
                }
            }
        } );
        // Legacy gallery: ids on the block itself.
        if ( ! images.length && block.attributes && Array.isArray( block.attributes.ids ) ) {
            block.attributes.ids.forEach( function ( id ) {
                id = parseInt( id, 10 );
                if ( id ) { images.push( id ); }
            } );
        }
        return { images: images, captions: captions };
    }

    /**
     * Name the new gallery after the post, numbered when the post has more than one Gallery block.
     *
     * @since 2.40.0
     */
    function galleryTitle( clientId, blocks, postTitle ) {
        var galleries = [];
        ( function walk( list ) {
            ( list || [] ).forEach( function ( b ) {
                if ( b.name === 'core/gallery' ) {
                    galleries.push( b.clientId );
                }
                walk( b.innerBlocks );
            } );
        }( blocks ) );

        var title = ( postTitle || '' ).trim() || __( 'Imported gallery', 'ml-slider-lightbox' );
        if ( galleries.length > 1 ) {
            /* translators: 1: post title, 2: gallery number within the post */
            title = wp.i18n.sprintf( __( '%1$s (Gallery %2$d)', 'ml-slider-lightbox' ), title, galleries.indexOf( clientId ) + 1 );
        }
        return title;
    }

    var withConvert = wp.compose.createHigherOrderComponent( function ( BlockEdit ) {
        return function ( props ) {
            if ( props.name !== 'core/gallery' ) {
                return el( BlockEdit, props );
            }

            var onConvert = function () {
                var block = wp.data.select( 'core/block-editor' ).getBlock( props.clientId );
                var data  = collect( block );
                if ( ! data.images.length ) {
                    notice( 'error', __( 'This gallery has no images to convert.', 'ml-slider-lightbox' ) );
                    return;
                }

                notice( 'info', __( 'Converting to MetaSlider Gallery…', 'ml-slider-lightbox' ) );

                var editor = wp.data.select( 'core/editor' );

                wp.apiFetch( {
                    path: cfg.restPath,
                    method: 'POST',
                    data: {
                        images: data.images,
                        captions: data.captions,
                        title: galleryTitle(
                            props.clientId,
                            wp.data.select( 'core/block-editor' ).getBlocks(),
                            editor ? editor.getEditedPostAttribute( 'title' ) : ''
                        )
                    }
                } ).then( function ( res ) {
                    if ( res && res.gallery_id ) {
                        var newBlock = wp.blocks.createBlock( 'ml-slider-lightbox/gallery', { galleryId: parseInt( res.gallery_id, 10 ) } );
                        wp.data.dispatch( 'core/block-editor' ).replaceBlock( props.clientId, newBlock );
                        notice( 'success', __( 'Converted to MetaSlider Gallery.', 'ml-slider-lightbox' ) );
                    } else {
                        notice( 'error', __( 'Conversion failed.', 'ml-slider-lightbox' ) );
                    }
                } ).catch( function ( err ) {
                    notice( 'error', ( err && err.message ) ? err.message : __( 'Conversion failed.', 'ml-slider-lightbox' ) );
                } );
            };

            return el(
                Fragment,
                null,
                el( BlockEdit, props ),
                el(
                    BlockControls,
                    null,
                    el(
                        ToolbarGroup,
                        null,
                        el(
                            ToolbarButton,
                            {
                                label: __( 'Convert to MetaSlider Gallery', 'ml-slider-lightbox' ),
                                onClick: onConvert,
                                showTooltip: true
                            },
                            __( 'Convert to MetaSlider Gallery', 'ml-slider-lightbox' )
                        )
                    )
                )
            );
        };
    }, 'withMLGalleryConvert' );

    wp.hooks.addFilter( 'editor.BlockEdit', 'ml-slider-lightbox/convert-core-gallery', withConvert );

    // Exposed for unit tests only
    if ( typeof module !== 'undefined' && module.exports ) {
        window.__mlGalleryConvertTestable = { galleryTitle: galleryTitle };
    }
}( window.wp ) );
