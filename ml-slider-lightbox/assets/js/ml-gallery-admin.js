/* global wp, mlGalleryAdmin, jQuery, tinymce */

/**
 * Read the editor form into the state object the preview route expects.
 * Pure: no side effects, no network. Later fields in a group win, which
 * makes a checked checkbox override the hidden "0" that precedes it.
 */
function collectGalleryState() {
	const groups = {
		ml_gallery_settings: 'settings',
		ml_gallery_appearance: 'appearance',
		ml_gallery_image_styles: 'image_styles',
		ml_gallery_pro_settings: 'pro_settings',
	};
	const VIEWPORTS = [ 'desktop', 'laptop', 'tablet', 'mobile' ];
	const modes = document.querySelector( '.ml-gallery-preview-modes' );
	const state = {
		id: ( typeof mlGalleryAdmin !== 'undefined' && mlGalleryAdmin.galleryId ) || 0,
		interactive: 1,
		viewport: VIEWPORTS.indexOf( modes && modes.getAttribute( 'data-viewport' ) ) !== -1
			? modes.getAttribute( 'data-viewport' )
			: 'desktop',
		image_ids: [],
		captions: {},
		settings: {},
		appearance: {},
		image_styles: {},
		pro_settings: {},
	};

	const csv = ( document.getElementById( 'ml_gallery_images' ) || {} ).value || '';
	state.image_ids = csv
		.split( ',' )
		.map( function ( s ) { return parseInt( s, 10 ); } )
		.filter( function ( n ) { return ! isNaN( n ); } );

	const fields = document.querySelectorAll( 'input[name], select[name], textarea[name]' );
	fields.forEach( function ( el ) {
		if ( ( el.type === 'checkbox' || el.type === 'radio' ) && ! el.checked ) {
			return;
		}
		const m = el.name.match( /^([a-z_]+)\[([^\]]+)\]$/ );
		if ( ! m ) { return; }
		const prefix = m[ 1 ];
		const key = m[ 2 ];
		if ( prefix === 'ml_gallery_captions' ) {
			state.captions[ key ] = el.value;
		} else if ( groups[ prefix ] ) {
			state[ groups[ prefix ] ][ key ] = el.value;
		}
	} );

	return state;
}

( function ( $ ) {
	'use strict';

	// ── Accessibility helpers (list + editor) ─────────────────────────────── //

	/**
	 * Announce a status message to screen readers (WCAG 4.1.3).
	 *
	 * @param {string} message Text to announce.
	 * @param {string} politeness 'polite' (default) or 'assertive'.
	 */
	function speak( message, politeness ) {
		if ( message && window.wp && wp.a11y && wp.a11y.speak ) {
			wp.a11y.speak( message, politeness || 'polite' );
		}
	}

	// The list page gets its few strings as mlGalleryAdminList, so the editor-only
	// code below stays behind the mlGalleryAdmin check.
	function i18n( key, fallback ) {
		var strings = typeof mlGalleryAdmin !== 'undefined' ? mlGalleryAdmin
			: ( typeof mlGalleryAdminList !== 'undefined' ? mlGalleryAdminList : null );
		return ( strings && strings[ key ] ) || fallback;
	}

	/**
	 * Keep Tab / Shift+Tab inside an open dialog (WCAG 2.4.3).
	 */
	function trapFocus( $dialog, e ) {
		if ( 'Tab' !== e.key ) {
			return;
		}
		var $focusable = $dialog.find( 'a[href], button, input, select, textarea, iframe, [tabindex]:not([tabindex="-1"])' )
			.filter( ':visible' ).not( ':disabled' );
		if ( ! $focusable.length ) {
			e.preventDefault();
			return;
		}
		var first = $focusable[ 0 ];
		var last  = $focusable[ $focusable.length - 1 ];
		if ( e.shiftKey && ( document.activeElement === first || ! $.contains( $dialog[ 0 ], document.activeElement ) ) ) {
			e.preventDefault();
			last.focus();
		} else if ( ! e.shiftKey && ( document.activeElement === last || ! $.contains( $dialog[ 0 ], document.activeElement ) ) ) {
			e.preventDefault();
			first.focus();
		}
	}

	// ── Usage modal (runs on list page) ──────────────────────────────────── //

	var $usageOpener = null;

	function closeUsageModal( id ) {
		$( '#ml-usage-modal-' + id ).fadeOut( 150 );
		$( '#ml-usage-overlay-' + id ).fadeOut( 150 );
		if ( $usageOpener ) {
			$usageOpener.trigger( 'focus' );
			$usageOpener = null;
		}
	}

	$( document ).on( 'click', '.ml-usage-btn', function () {
		var id = $( this ).data( 'id' );
		$usageOpener = $( this );
		$( '#ml-usage-modal-' + id ).fadeIn( 200, function () {
			$( this ).find( '.ml-usage-modal-close' ).trigger( 'focus' );
		} );
		$( '#ml-usage-overlay-' + id ).fadeIn( 200 );
	} );

	$( document ).on( 'keydown', '.ml-usage-modal', function ( e ) {
		trapFocus( $( this ), e );
	} );

	$( document ).on( 'click', '.ml-usage-modal-close, .ml-modal-overlay', function () {
		closeUsageModal( $( this ).data( 'id' ) );
	} );

	$( document ).on( 'keydown', function ( e ) {
		if ( 27 === e.which ) {
			$( '.ml-usage-modal:visible' ).each( function () {
				closeUsageModal( $( this ).data( 'id' ) );
			} );
		}
	} );

	// ── Click-to-copy shortcode (runs on list + editor) ───────────────────── //

	// navigator.clipboard only exists in secure contexts (HTTPS / localhost).
	// On plain HTTP it is undefined, so fall back to execCommand('copy').
	function copyText( text ) {
		if ( navigator.clipboard && navigator.clipboard.writeText ) {
			return navigator.clipboard.writeText( text );
		}
		return new Promise( function ( resolve, reject ) {
			var ta = document.createElement( 'textarea' );
			ta.value = text;
			ta.setAttribute( 'readonly', '' );
			ta.style.position = 'fixed';
			ta.style.left = '-9999px';
			document.body.appendChild( ta );
			ta.select();
			var ok = false;
			try {
				ok = document.execCommand( 'copy' );
			} catch ( e ) {
				ok = false;
			}
			document.body.removeChild( ta );
			ok ? resolve() : reject();
		} );
	}

	$( document ).on( 'click', '.ml-shortcode-copy', function () {
		var $el  = $( this );
		var text = $el.find( '.ml-shortcode-value' ).text().trim();
		copyText( text ).then( function () {
			var $check = $el.siblings( '.ml-shortcode-copied' );
			$check.show();
			speak( i18n( 'copiedLabel', 'Shortcode copied to clipboard.' ) );
			setTimeout( function () { $check.hide(); }, 2000 );
		} );
	} );

	// The list-table shortcode and the editor's shortcode box are click-to-copy
	// elements; let keyboard users activate them too (WCAG 2.1.1).
	$( document ).on( 'keydown', '.ml-shortcode-copy, .ml-gallery-shortcode-pre', function ( e ) {
		if ( 'Enter' === e.key || ' ' === e.key ) {
			e.preventDefault();
			$( this ).trigger( 'click' );
		}
	} );

	function copyShortcodeFromRow( $row ) {
		var text = $row.find( '.ml-gallery-shortcode-pre' ).text().trim();
		copyText( text ).then( function () {
			speak( i18n( 'copiedLabel', 'Shortcode copied to clipboard.' ) );
			var $icon = $row.find( '.ml-shortcode-copy-btn .dashicons' );
			$icon.removeClass( 'dashicons-clipboard' ).addClass( 'dashicons-yes' );
			setTimeout( function () {
				$icon.removeClass( 'dashicons-yes' ).addClass( 'dashicons-clipboard' );
			}, 2000 );
		} );
	}

	$( document ).on( 'click', '.ml-shortcode-copy-btn', function () {
		copyShortcodeFromRow( $( this ).closest( '.ml-shortcode-row' ) );
	} );

	$( document ).on( 'click', '.ml-gallery-shortcode-pre', function () {
		copyShortcodeFromRow( $( this ).closest( '.ml-shortcode-row' ) );
	} );

	if ( typeof wp === 'undefined' || typeof wp.media === 'undefined' ) {
		return;
	}

	if ( typeof mlGalleryAdmin === 'undefined' ) {
		return;
	}

	const EDITOR_ID = 'ml-gallery-caption-editor';

	let mediaUploader;
	let $editingItem = null;
	let captionFields = null;   // fetched { source: {value, editable, reason} }
	let captionRequest = 0;
	let currentSource = 'manual';

	/**
	 * Rebuild the hidden CSV field from current preview items (preserving order).
	 */
	function syncHiddenField() {
		const ids = [];
		$( '#ml-gallery-preview .ml-gallery-item' ).each( function () {
			ids.push( $( this ).data( 'id' ) );
		} );
		$( '#ml_gallery_images' ).val( ids.join( ',' ) );
		$( '#ml-gallery-preview' ).toggleClass( 'is-empty', ids.length === 0 );
		$( document ).trigger( 'ml-gallery:images-changed' );
	}

	/**
	 * Pencil SVG used on dynamically-added thumbnails.
	 */
	const pencilSVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>';

	function imageSortKeys( attachment ) {
		let name = attachment.filename || '';
		if ( ! name && attachment.url ) {
			name = attachment.url.split( '?' )[0].split( '#' )[0].split( '/' ).pop();
		}
		const parsed = attachment.date ? Date.parse( attachment.date ) : NaN;
		const date   = isNaN( parsed )
			? Math.floor( Date.now() / 1000 )
			: Math.floor( parsed / 1000 ) + ( mlGalleryAdmin.gmtOffset || 0 );
		return {
			date    : date,
			filename: name.toLowerCase(),
		};
	}

	/**
	 * Append one attachment thumbnail to the preview grid.
	 * Skips duplicates silently.
	 *
	 * @param {Object} attachment wp.media attachment JSON.
	 * @param {string} position   'start' to prepend, otherwise append.
	 */
	function addImageToPreview( attachment, position ) {
		const id      = attachment.id;
		const isVideo = attachment.type === 'video';
		const videoArt = ( isVideo && attachment.image && attachment.image.src && attachment.image.src !== attachment.icon )
			? attachment.image.src
			: '';
		const thumb   = ( attachment.sizes && attachment.sizes.medium )
			? attachment.sizes.medium.url
			: ( ( attachment.sizes && attachment.sizes.thumbnail )
				? attachment.sizes.thumbnail.url
				: ( isVideo ? ( videoArt || mlGalleryAdmin.videoPlaceholder ) : attachment.url ) );

		if ( $( '#ml-gallery-preview [data-id="' + id + '"]' ).length ) {
			return;
		}

		const keys    = imageSortKeys( attachment );
		const $item   = $( '<div>' ).addClass( 'ml-gallery-item' )
			.attr( {
				'data-id'      : id,
				'data-full'    : isVideo ? '' : ( attachment.url || thumb ),
				'data-date'    : keys.date,
				'data-filename': keys.filename,
			} );
		if ( isVideo ) {
			$item.addClass( 'ml-gallery-item--video' );
		}
		const $img    = $( '<img>' ).attr( { src: thumb, alt: '' } );

		const $remove = $( '<button>' ).attr( {
			type        : 'button',
			'aria-label': mlGalleryAdmin.removeLabel,
		} ).addClass( 'ml-gallery-remove' ).text( '\u00d7' );

		const $bar = $( '<button>' ).attr( {
			type        : 'button',
			'aria-label': mlGalleryAdmin.addCaptionLabel,
		} ).addClass( 'ml-gallery-caption-bar' );
		$bar.html( pencilSVG );
		$( '<span>' ).addClass( 'ml-gallery-caption-bar-text' )
			.text( mlGalleryAdmin.addCaptionLabel )
			.appendTo( $bar );

		const $captionInput = $( '<input>' ).attr( {
			type: 'hidden',
			name: 'ml_gallery_captions[' + id + ']',
		} ).addClass( 'ml-gallery-caption-input' ).val( '' );

		$item.append( $img ).append( $remove ).append( $bar ).append( $captionInput );

		// Videos added without a reload have no poster override yet; the input
		// records the native art so the clear button can restore it. The picker
		// is cloned from the modal's copy so the two never drift apart.
		if ( isVideo ) {
			$item.append( $( '<input>' ).attr( {
				type                 : 'hidden',
				name                 : 'ml_gallery_posters[' + id + ']',
				'data-fallback-thumb': thumb,
			} ).addClass( 'ml-gallery-poster-input' ).val( '' ) );

			$item.append( $( '#ml-caption-modal .ml-poster-control' ).clone().removeClass( 'is-hidden' ) );

			if ( ! videoArt && attachment.url ) {
				$item.attr( 'data-video-src', attachment.url );
			}
		}

		let initial = '';
		if ( mlGalleryAdmin.captionSource === 'media_caption' ) {
			initial = attachment.caption || '';
		} else if ( mlGalleryAdmin.captionSource === 'media_description' ) {
			initial = attachment.description || '';
		}
		const plainInit = $( '<textarea>' ).html( initial.replace( /<[^>]*>/g, '' ) ).val().trim();
		if ( plainInit ) {
			$item.addClass( 'has-caption' );
			$bar.find( '.ml-gallery-caption-bar-text' ).text( plainInit );
		}

		if ( position === 'start' ) {
			$( '#ml-gallery-preview' ).prepend( $item );
		} else {
			$( '#ml-gallery-preview' ).append( $item );
		}

		$( document ).trigger( 'ml-gallery-image-added' );
	}

	// ── Media library ─────────────────────────────────────────────────────── //

	/**
	 * Open the wp.media frame on a given tab.
	 *
	 * @param {string} mode 'upload' (Upload Files tab) or 'browse' (Media Library tab).
	 */
	function openMediaFrame( mode ) {
		if ( ! mediaUploader ) {
			mediaUploader = wp.media( {
				title   : mlGalleryAdmin.selectTitle,
				button  : { text: mlGalleryAdmin.selectButton },
				multiple: true,
				library : { type: [ 'image', 'video' ] },
			} );

			mediaUploader.on( 'select', function () {
				const position = $( 'input[name="ml_gallery_settings[add_position]"]:checked' ).val() || 'end';
				let selected   = mediaUploader.state().get( 'selection' ).toJSON();

				if ( position === 'start' ) {
					selected = selected.slice().reverse();
				}

				selected.forEach( function ( attachment ) {
					addImageToPreview( attachment, position );
				} );
				syncHiddenField();
				speak( i18n( 'addedLabel', 'Media added.' ) );
			} );
		}

		mediaUploader.open();

		if ( mode && mediaUploader.content ) {
			mediaUploader.content.mode( mode );
		}
	}

	/**
	 * Close the add-images method menu and reset the caret state.
	 */
	function closeAddMenu() {
		$( '.ml-gallery-add-menu' ).prop( 'hidden', true );
		$( '.ml-gallery-add-caret' ).attr( 'aria-expanded', 'false' );
	}

	$( document ).on( 'click', '#ml-gallery-add-images', function ( e ) {
		e.preventDefault();
		closeAddMenu();
		openMediaFrame( 'browse' );
	} );

	$( document ).on( 'click', '#ml-gallery-preview.is-empty', function ( e ) {
		e.preventDefault();
		closeAddMenu();
		openMediaFrame( 'browse' );
	} );

	$( document ).on( 'click', '.ml-gallery-add-caret', function ( e ) {
		e.preventDefault();
		const $menu = $( '.ml-gallery-add-menu' );
		const willOpen = $menu.prop( 'hidden' );
		$menu.prop( 'hidden', ! willOpen );
		$( this ).attr( 'aria-expanded', String( willOpen ) );
		if ( willOpen ) {
			$menu.find( '[role="menuitem"]' ).filter( ':visible' ).first().trigger( 'focus' );
		}
	} );

	// role="menu" promises arrow-key navigation (WAI-ARIA menu pattern).
	$( document ).on( 'keydown', '.ml-gallery-add-menu', function ( e ) {
		const $items = $( this ).find( '[role="menuitem"]' ).filter( ':visible' );
		if ( ! $items.length ) {
			return;
		}
		let i = $items.index( document.activeElement );
		if ( 'ArrowDown' === e.key ) {
			i = ( i + 1 ) % $items.length;
		} else if ( 'ArrowUp' === e.key ) {
			i = ( i - 1 + $items.length ) % $items.length;
		} else if ( 'Home' === e.key ) {
			i = 0;
		} else if ( 'End' === e.key ) {
			i = $items.length - 1;
		} else if ( 'Tab' === e.key ) {
			closeAddMenu();
			return;
		} else {
			return;
		}
		e.preventDefault();
		$items.eq( i ).trigger( 'focus' );
	} );

	$( document ).on( 'click', '.ml-gallery-add-menu [role="menuitem"]', function ( e ) {
		e.preventDefault();
		const method = this.dataset.method;
		closeAddMenu();
		if ( 'server' === method ) {
			openFolderModal();
		} else if ( 'zip' === method ) {
			openZipPicker();
		} else if ( 'livid' === method ) {
			openLividModal();
		} else if ( 'upload' === method || 'browse' === method ) {
			// Only this plugin's own methods are media frame modes. Anything else
			// was rendered by an add-on, and is left for the add-on to handle.
			openMediaFrame( method );
		}
	} );

	$( document ).on( 'click', function ( e ) {
		if ( ! $( e.target ).closest( '.ml-gallery-add-split' ).length ) {
			closeAddMenu();
		}
	} );

	$( document ).on( 'keydown', function ( e ) {
		if ( 'Escape' === e.key && ! $( '.ml-gallery-add-menu' ).prop( 'hidden' ) ) {
			closeAddMenu();
			$( '.ml-gallery-add-caret' ).trigger( 'focus' );
		}
	} );

	// ── Server folder import ──────────────────────────────────────────────────── //

	function openFolderModal() {
		$( '#ml-folder-modal' ).addClass( 'is-open' );
		browseFolder( '' );
		$( '#ml-folder-close' ).trigger( 'focus' );
	}

	function closeFolderModal() {
		$( '#ml-folder-modal' ).removeClass( 'is-open' );
		$( '#ml-folder-results' ).empty();
		$( '#ml-folder-breadcrumb' ).empty();
		$( '#ml-folder-status' ).text( '' );
		$( '#ml-gallery-add-images' ).trigger( 'focus' );
	}

	$( document ).on( 'change', '.ml-folder-check', function () {
		$( this ).closest( '.ml-folder-tile' ).toggleClass( 'is-selected', this.checked );
	} );

	function browseFolder( path ) {
		const $results = $( '#ml-folder-results' ).html(
			'<p class="ml-folder-msg">' + mlGalleryAdmin.folderLoading + '</p>'
		);
		$( '#ml-folder-status' ).text( '' );

		$.post( ajaxurl, {
			action  : 'ml_gallery_browse_folder',
			_wpnonce: mlGalleryAdmin.folderNonce,
			path    : path,
		} ).done( function ( res ) {
			if ( ! res || ! res.success ) {
				$results.html( '<p class="ml-folder-msg">' + mlGalleryAdmin.folderError + '</p>' );
				return;
			}
			renderFolder( res.data );
		} ).fail( function () {
			$results.html( '<p class="ml-folder-msg">' + mlGalleryAdmin.folderError + '</p>' );
		} );
	}

	function renderFolder( data ) {
		const $bc = $( '#ml-folder-breadcrumb' ).empty();
		data.breadcrumb.forEach( function ( crumb, i ) {
			if ( i > 0 ) {
				$bc.append( document.createTextNode( ' / ' ) );
			}
			$( '<a href="#" class="ml-folder-crumb"></a>' )
				.text( crumb.name )
				.attr( 'data-path', crumb.path )
				.appendTo( $bc );
		} );

		const $results = $( '#ml-folder-results' ).empty();

		data.folders.forEach( function ( folder ) {
			$( '<button type="button" class="ml-folder-tile ml-folder-dir"></button>' )
				.attr( 'data-path', folder.path )
				.html( '<span class="ml-folder-icon" aria-hidden="true">📁</span>' )
				.append( $( '<span class="ml-folder-name"></span>' ).text( folder.name ) )
				.appendTo( $results );
		} );

		data.images.forEach( function ( img ) {
			const $tile = $( '<label class="ml-folder-tile ml-folder-img"></label>' );
			$( '<input type="checkbox" class="ml-folder-check">' ).attr( 'data-path', img.path ).appendTo( $tile );
			$( '<img>' ).attr( { src: img.url, alt: '' } ).appendTo( $tile );
			$( '<span class="ml-folder-name"></span>' ).text( img.name ).appendTo( $tile );
			$tile.appendTo( $results );
		} );

		if ( ! data.folders.length && ! data.images.length ) {
			$results.html( '<p class="ml-folder-msg">' + mlGalleryAdmin.folderEmpty + '</p>' );
		}

		$( '#ml-folder-status' ).text( data.truncated ? mlGalleryAdmin.folderTruncated : '' );
	}

	$( document ).on( 'click', '.ml-folder-dir', function () {
		browseFolder( $( this ).attr( 'data-path' ) );
	} );

	$( document ).on( 'click', '.ml-folder-crumb', function ( e ) {
		e.preventDefault();
		browseFolder( $( this ).attr( 'data-path' ) );
	} );

	$( document ).on( 'click', '#ml-folder-close, #ml-folder-cancel, #ml-folder-overlay', function () {
		closeFolderModal();
	} );

	$( document ).on( 'keydown', function ( e ) {
		if ( 'Escape' === e.key && $( '#ml-folder-modal' ).hasClass( 'is-open' ) ) {
			closeFolderModal();
		}
	} );

	$( document ).on( 'click', '#ml-folder-import', function () {
		const paths = $( '#ml-folder-results .ml-folder-check:checked' ).map( function () {
			return $( this ).attr( 'data-path' );
		} ).get();

		if ( ! paths.length ) {
			$( '#ml-folder-status' ).text( mlGalleryAdmin.folderNoSel );
			return;
		}

		const $btn = $( this ).prop( 'disabled', true );
		$( '#ml-folder-status' ).text( mlGalleryAdmin.folderImporting );

		$.post( ajaxurl, {
			action  : 'ml_gallery_import_folder',
			_wpnonce: mlGalleryAdmin.folderNonce,
			paths   : paths,
		} ).done( function ( res ) {
			if ( res && res.success && res.data && res.data.attachments ) {
				const position = $( 'input[name="ml_gallery_settings[add_position]"]:checked' ).val() || 'end';
				let list = res.data.attachments;
				if ( 'start' === position ) {
					list = list.slice().reverse();
				}
				list.forEach( function ( att ) {
					addImageToPreview( {
						id   : att.id,
						url  : att.url,
						sizes: { thumbnail: { url: att.thumb } },
					}, position );
				} );
				syncHiddenField();

				const skipped = res.data.skipped || 0;
				if ( skipped > 0 ) {
					$( '#ml-folder-status' ).text(
						mlGalleryAdmin.folderImported
							.replace( '%1$d', list.length )
							.replace( '%2$d', skipped )
					);
				} else {
					closeFolderModal();
					speak( i18n( 'importedAll', 'Imported %d image(s).' ).replace( '%d', list.length ) );
				}
			} else {
				$( '#ml-folder-status' ).text( mlGalleryAdmin.folderError );
			}
		} ).fail( function () {
			$( '#ml-folder-status' ).text( mlGalleryAdmin.folderError );
		} ).always( function () {
			$btn.prop( 'disabled', false );
		} );
	} );

	// ── ZIP import ────────────────────────────────────────────────────────── //

	function openZipPicker() {
		$( '#ml-zip-input' ).val( '' ).trigger( 'click' );
	}

	function closeZipModal() {
		$( '#ml-zip-modal' ).removeClass( 'is-open' );
		$( '#ml-zip-status' ).text( '' );
		$( '#ml-gallery-add-images' ).trigger( 'focus' );
	}

	$( document ).on( 'click', '#ml-zip-close, #ml-zip-overlay', function () {
		closeZipModal();
	} );

	$( document ).on( 'keydown', function ( e ) {
		if ( 'Escape' === e.key && $( '#ml-zip-modal' ).hasClass( 'is-open' ) ) {
			closeZipModal();
		}
	} );

	$( document ).on( 'change', '#ml-zip-input', function () {
		const file = this.files && this.files[0];
		if ( ! file ) {
			return;
		}

		$( '#ml-zip-modal' ).addClass( 'is-open' );
		$( '#ml-zip-close' ).trigger( 'focus' );
		$( '#ml-zip-status' ).text( mlGalleryAdmin.zipUploading );

		const fd = new FormData();
		fd.append( 'action', 'ml_gallery_import_zip' );
		fd.append( '_wpnonce', mlGalleryAdmin.folderNonce );
		fd.append( 'zip', file );

		$.ajax( {
			url        : ajaxurl,
			method     : 'POST',
			data       : fd,
			processData: false,
			contentType: false,
			xhr        : function () {
				const xhr = new window.XMLHttpRequest();
				xhr.upload.addEventListener( 'progress', function ( e ) {
					if ( e.lengthComputable ) {
						const pct = Math.round( ( e.loaded / e.total ) * 100 );
						if ( pct >= 100 ) {
							$( '#ml-zip-status' ).text( mlGalleryAdmin.zipImporting );
						} else {
							$( '#ml-zip-status' ).text( mlGalleryAdmin.zipUploading + ' ' + pct + '%' );
						}
					}
				} );
				return xhr;
			},
		} ).done( function ( res ) {
			if ( ! res || ! res.success || ! res.data ) {
				let m = mlGalleryAdmin.zipError;
				if ( res && res.data && res.data.message ) {
					m = res.data.message;
				} else if ( '0' === res || '-1' === res || 0 === res ) {
					m = mlGalleryAdmin.zipRejected;
				}
				$( '#ml-zip-status' ).text( m );
				return;
			}

			const atts = res.data.attachments || [];
			if ( atts.length ) {
				const position = $( 'input[name="ml_gallery_settings[add_position]"]:checked' ).val() || 'end';
				let list = atts;
				if ( 'start' === position ) {
					list = list.slice().reverse();
				}
				list.forEach( function ( att ) {
					addImageToPreview( {
						id   : att.id,
						url  : att.url,
						sizes: { thumbnail: { url: att.thumb } },
					}, position );
				} );
				syncHiddenField();
			}

			const skipped = res.data.skipped || 0;
			if ( ! atts.length && ! skipped ) {
				$( '#ml-zip-status' ).text( mlGalleryAdmin.zipNone );
				return;
			}

			let msg = mlGalleryAdmin.zipDone
				.replace( '%1$d', atts.length )
				.replace( '%2$d', skipped );
			if ( res.data.truncated ) {
				msg += ' ' + mlGalleryAdmin.zipTruncated;
			}
			$( '#ml-zip-status' ).text( msg );

			if ( ! skipped && ! res.data.truncated ) {
				closeZipModal();
				speak( msg );
			}
		} ).fail( function ( jqXHR ) {
			let m = mlGalleryAdmin.zipError;
			if ( jqXHR && jqXHR.responseJSON && jqXHR.responseJSON.data && jqXHR.responseJSON.data.message ) {
				m = jqXHR.responseJSON.data.message;
			} else if ( jqXHR && 413 === jqXHR.status ) {
				m = mlGalleryAdmin.zipRejected;
			} else if ( jqXHR && jqXHR.status ) {
				m += ' (HTTP ' + jqXHR.status + ')';
			}
			$( '#ml-zip-status' ).text( m );
		} );
	} );

	$( document ).on( 'click', '.ml-gallery-remove', function ( e ) {
		e.preventDefault();
		const $item = $( this ).closest( '.ml-gallery-item' );
		// Keep keyboard focus in the grid rather than dropping it to <body> (WCAG 2.4.3).
		let $next = $item.next( '.ml-gallery-item' );
		if ( ! $next.length ) {
			$next = $item.prev( '.ml-gallery-item' );
		}
		$item.remove();
		syncHiddenField();
		speak( i18n( 'removedLabel', 'Media item removed.' ) );
		if ( $next.length ) {
			$next.find( '.ml-gallery-remove' ).trigger( 'focus' );
		} else {
			$( '#ml-gallery-add-images' ).trigger( 'focus' );
		}
	} );

	// ── Livid video ───────────────────────────────────────────────────────── //

	function openLividModal() {
		$( '#ml-livid-status' ).text( '' );
		$( '#ml-livid-modal' ).addClass( 'is-open' );
		$( '#ml-livid-url' ).val( '' ).trigger( 'focus' );
	}

	function closeLividModal() {
		$( '#ml-livid-modal' ).removeClass( 'is-open' );
		$( '#ml-livid-url' ).val( '' );
		$( '#ml-gallery-add-images' ).trigger( 'focus' );
	}

	$( document ).on( 'click', '#ml-livid-close, #ml-livid-cancel, #ml-livid-overlay', function () {
		closeLividModal();
	} );

	$( document ).on( 'keydown', function ( e ) {
		if ( 'Escape' === e.key && $( '#ml-livid-modal' ).hasClass( 'is-open' ) ) {
			closeLividModal();
		}
	} );

	$( document ).on( 'keydown', '#ml-livid-url', function ( e ) {
		if ( 'Enter' === e.key ) {
			e.preventDefault();
			$( '#ml-livid-add' ).trigger( 'click' );
		}
	} );

	$( document ).on( 'click', '#ml-livid-add', function () {
		const url     = String( $( '#ml-livid-url' ).val() || '' ).trim();
		const $status = $( '#ml-livid-status' );

		if ( ! url ) {
			$status.text( mlGalleryAdmin.lividInvalid );
			return;
		}

		const $btn = $( this ).prop( 'disabled', true );
		$status.text( mlGalleryAdmin.lividAdding );

		$.post( ajaxurl, {
			action  : 'ml_gallery_add_livid',
			_wpnonce: mlGalleryAdmin.folderNonce,
			url     : url,
		} ).done( function ( res ) {
			if ( res && res.success && res.data ) {
				const position = $( 'input[name="ml_gallery_settings[add_position]"]:checked' ).val() || 'end';
				addImageToPreview( res.data, position );
				syncHiddenField();
				closeLividModal();
				speak( i18n( 'addedLabel', 'Media added.' ) );
			} else {
				$status.text( ( res && res.data && res.data.message ) || mlGalleryAdmin.lividError );
			}
		} ).fail( function ( xhr ) {
			const data = xhr && xhr.responseJSON && xhr.responseJSON.data;
			$status.text( ( data && data.message ) || mlGalleryAdmin.lividError );
		} ).always( function () {
			$btn.prop( 'disabled', false );
		} );
	} );

	// ── Add-on items ──────────────────────────────────────────────────────── //

	// Inbound counterpart to the events published above: an add-on hands us a
	// prepared attachment and we build the tile with our own code path.
	$( document ).on( 'ml-gallery:add-item', function ( e, attachment, position ) {
		if ( ! attachment || ! attachment.id ) {
			return;
		}

		addImageToPreview( attachment, position || 'end' );
		syncHiddenField();
	} );

	// ── Caption modal ─────────────────────────────────────────────────────── //

	/**
	 * Returns the classic-editor API regardless of whether Gutenberg is active.
	 * Gutenberg overwrites wp.editor with its own package; WP preserves the
	 * TinyMCE helpers as wp.oldEditor.
	 *
	 * @returns {Object|null}
	 */
	function getWpEditor() {
		if ( ! window.wp ) {
			return null;
		}
		return wp.oldEditor || wp.editor || null;
	}

	function activeGalleryId() {
		return parseInt( mlGalleryAdmin.galleryId, 10 ) || 0;
	}

	function fetchCaptionFields( id ) {
		return $.post( ajaxurl, {
			action        : 'ml_get_caption_fields',
			attachment_id : id,
			gallery_id    : activeGalleryId(),
			_wpnonce      : mlGalleryAdmin.captionNonce,
		} );
	}

	function saveCaptionField( id, source, content ) {
		return $.post( ajaxurl, {
			action        : 'ml_save_caption',
			attachment_id : id,
			gallery_id    : activeGalleryId(),
			source        : source,
			content       : content,
			_wpnonce      : mlGalleryAdmin.captionNonce,
		} );
	}

	function resolvedBarValue() {
		if ( ! captionFields ) { return ''; }
		const src = mlGalleryAdmin.captionSource || 'manual';
		let val = ( captionFields[ src ] && captionFields[ src ].value ) || '';
		if ( ! val && src !== 'manual' && captionFields.manual ) {
			val = captionFields.manual.value || '';
		}
		return val;
	}

	function renderCaptionTabs() {
		$( '.ml-caption-tab' ).each( function () {
			const src      = $( this ).data( 'source' );
			const isActive = src === currentSource;
			const isShown  = src === mlGalleryAdmin.captionSource;
			$( this ).toggleClass( 'is-active', isActive )
				.attr( { 'aria-selected': String( isActive ), tabindex: isActive ? '0' : '-1' } );
			$( this ).toggleClass( 'is-shown', isShown )
				.attr( 'title', isShown ? mlGalleryAdmin.captionShownBadge : null );
			// The badge is visual only; expose its meaning as text (WCAG 1.1.1 / 1.3.1).
			$( this ).find( '.ml-caption-tab-badge' ).empty().append(
				isShown ? $( '<span class="screen-reader-text"></span>' ).text( ' (' + mlGalleryAdmin.captionShownBadge + ')' ) : null
			);
		} );

		$( '#ml-caption-editor-wrap' ).attr( {
			role             : 'tabpanel',
			'aria-labelledby': 'ml-caption-tab-' + currentSource,
		} );

		const field    = ( captionFields && captionFields[ currentSource ] ) || { editable: true, reason: '' };
		const isMedia  = currentSource === 'media_caption' || currentSource === 'media_description';
		$( '#ml-caption-note' ).prop( 'hidden', ! isMedia ).text( isMedia ? mlGalleryAdmin.captionMediaNote : '' );

		const ro = ! field.editable;
		$( '#ml-caption-readonly' ).prop( 'hidden', ! ro ).text(
			ro ? ( field.reason === 'perm' ? mlGalleryAdmin.captionReadonlyPerm : mlGalleryAdmin.captionReadonlySource ) : ''
		);
		setEditorReadonly( ro );
	}

	function setEditorReadonly( ro ) {
		const ed = typeof tinymce !== 'undefined' ? tinymce.get( EDITOR_ID ) : null;
		if ( ed ) { ed.getBody().setAttribute( 'contenteditable', ro ? 'false' : 'true' ); }
		$( '#ml-caption-tabs' ).closest( '#ml-caption-editor-col' ).toggleClass( 'is-readonly', ro );
	}

	function setEditorContent( html ) {
		const ed = typeof tinymce !== 'undefined' ? tinymce.get( EDITOR_ID ) : null;
		if ( ed ) { ed.setContent( html || '' ); } else { $( '#' + EDITOR_ID ).val( html || '' ); }
		updateCaptionOverlay( html || '' );
	}

	function captionPreviewSrc( $item ) {
		return $item.attr( 'data-full' ) || $item.find( 'img' ).attr( 'src' );
	}

	// The caption modal is one shared instance, so add-ons rendering into it need
	// to be told which item it is showing, on open and on every nav step.
	function announceCaptionItem( $item ) {
		$( document ).trigger( 'ml-gallery:caption-item', [ $item.data( 'id' ), $item ] );
	}

	let $captionOpener = null;

	function openCaptionModal( $item ) {
		$editingItem      = $item;
		$captionOpener    = $item.find( '.ml-gallery-caption-bar' );

		$( '#ml-caption-preview-img' ).attr( 'src', captionPreviewSrc( $item ) );
		announceCaptionItem( $item );
		$( '#ml-caption-modal' ).addClass( 'is-open' );
		$( 'body' ).addClass( 'ml-modal-open' );

		updateCaptionNav();

		const wpEd = getWpEditor();
		if ( wpEd && wpEd.remove ) {
			wpEd.remove( EDITOR_ID );
		}

		// remove() flushes the outgoing caption back into the textarea, which is
		// what initialize() below seeds the new editor from.
		setEditorContent( '' );

		setTimeout( function () {
			if ( wpEd && wpEd.initialize ) {
				wpEd.initialize( EDITOR_ID, {
					tinymce: {
						wpautop    : false,
						height     : 160,
						toolbar1   : 'fontsizeselect | bold italic underline strikethrough | bullist numlist blockquote | alignleft aligncenter alignright | link unlink | removeformat | undo redo',
						toolbar2   : '',
						statusbar  : false,
						resize     : false,
					},
					quicktags    : { buttons: 'strong,em,del,ul,ol,li,link,close' },
					mediaButtons : false,
				} );
			}

			setTimeout( function () {
				const ed = typeof tinymce !== 'undefined' ? tinymce.get( EDITOR_ID ) : null;
				if ( ed ) {
					ed.on( 'keyup input change', function () {
						updateCaptionOverlay( ed.getContent() );
					} );
					ed.on( 'keydown', function ( e ) {
						if ( 27 === e.keyCode ) {
							e.preventDefault();
							commitCurrentSource().always( closeCaptionModal );
						}
					} );
				}

				applyCaptionFields( $editingItem ).done( function () {
					if ( ed ) { ed.focus(); }
				} );
			}, 300 );
		}, 50 );
	}

	function closeCaptionModal() {
		const wpEd = getWpEditor();
		if ( wpEd && wpEd.remove ) {
			wpEd.remove( EDITOR_ID );
		}
		$( '#ml-caption-modal' ).removeClass( 'is-open' );
		$( 'body' ).removeClass( 'ml-modal-open' );
		$editingItem = null;
		// Return focus to the caption button that opened the dialog (WCAG 2.4.3).
		if ( $captionOpener && $captionOpener.closest( 'body' ).length ) {
			$captionOpener.trigger( 'focus' );
		}
		$captionOpener = null;
	}

	function getEditorContent() {
		const wpEd = getWpEditor();
		if ( wpEd && wpEd.getContent ) {
			return wpEd.getContent( EDITOR_ID ) || '';
		}
		return $( '#' + EDITOR_ID ).val() || '';
	}

	function commitCurrentSource() {
		if ( ! $editingItem || ! captionFields ) { return $.Deferred().resolve().promise(); }

		const field = captionFields[ currentSource ] || { editable: true };
		if ( ! field.editable ) { return $.Deferred().resolve().promise(); }

		const content = getEditorContent();
		captionFields[ currentSource ] = $.extend( {}, field, { value: content } );

		if ( currentSource === 'manual' ) {
			$editingItem.find( '.ml-gallery-caption-input' ).val( content );
			$( document ).trigger( 'ml-gallery:images-changed' );
		}

		refreshCaptionBar( $editingItem );

		const id     = $editingItem.data( 'id' );
		const saving = saveCaptionField( id, currentSource, content );

		if ( currentSource !== 'manual' ) {
			saving.done( function () {
				$( document ).trigger( 'ml-gallery:images-changed' );
			} );
		}

		return saving;
	}

	function refreshCaptionBar( $item ) {
		const html    = resolvedBarValue();
		const plain   = $( '<textarea>' ).html( html.replace( /<[^>]*>/g, '' ) ).val().trim();
		const hasText = plain !== '';
		$item.toggleClass( 'has-caption', hasText );
		const $bar = $item.find( '.ml-gallery-caption-bar' );
		$bar.find( '.ml-gallery-caption-bar-text' )
			.text( hasText ? plain : mlGalleryAdmin.addCaptionLabel );
		$bar.attr( 'aria-label', hasText ? mlGalleryAdmin.editCaptionLabel : mlGalleryAdmin.addCaptionLabel );
	}

	function updateCaptionNav() {
		const $items = $( '#ml-gallery-preview .ml-gallery-item' );
		const total  = $items.length;
		const index  = $items.index( $editingItem );

		const single = total < 2;
		$( '#ml-caption-prev' ).toggle( ! single ).prop( 'disabled', index <= 0 );
		$( '#ml-caption-next' ).toggle( ! single ).prop( 'disabled', index >= total - 1 );
	}

	// Stepping through images outruns the fetch, so blank the editor up front and
	// only paint a response while it is still the one we asked for.
	function applyCaptionFields( $item ) {
		currentSource = mlGalleryAdmin.captionSource || 'manual';
		captionFields = null;
		setEditorContent( '' );

		const token = ++captionRequest;

		return fetchCaptionFields( $item.data( 'id' ) ).done( function ( res ) {
			if ( token !== captionRequest ) { return; }
			captionFields = ( res && res.data && res.data.fields ) || null;
			renderCaptionTabs();
			const field = ( captionFields && captionFields[ currentSource ] ) || { value: '' };
			setEditorContent( field.value );
		} );
	}

	function loadCaptionItem( $item ) {
		$editingItem = $item;
		$( '#ml-caption-preview-img' ).attr( 'src', captionPreviewSrc( $item ) );
		announceCaptionItem( $item );
		applyCaptionFields( $item );
		updateCaptionNav();
	}

	function updateCaptionOverlay( content ) {
		content = content || getEditorContent();
		const hasText = $( '<textarea>' ).html( content.replace( /<[^>]*>/g, '' ) ).val().trim() !== '';
		$( '#ml-caption-preview-overlay' ).html( hasText ? content : '' );
	}

	function navigateCaption( direction ) {
		if ( ! $editingItem ) {
			return;
		}

		commitCurrentSource();

		const $items = $( '#ml-gallery-preview .ml-gallery-item' );
		const target = $items.index( $editingItem ) + direction;
		if ( target < 0 || target >= $items.length ) {
			return;
		}

		loadCaptionItem( $items.eq( target ) );
	}

	$( document ).on( 'click', '.ml-gallery-caption-bar', function ( e ) {
		e.preventDefault();
		openCaptionModal( $( this ).closest( '.ml-gallery-item' ) );
	} );

	$( document ).on( 'click', '.ml-caption-tab', function () {
		const next = $( this ).data( 'source' );
		if ( next === currentSource ) { return; }
		commitCurrentSource().always( function () {
			currentSource = next;
			renderCaptionTabs();
			const field = ( captionFields && captionFields[ currentSource ] ) || { value: '' };
			setEditorContent( field.value );
		} );
	} );

	$( document ).on( 'click', '#ml-caption-done, #ml-caption-close, #ml-caption-overlay', function () {
		commitCurrentSource().always( closeCaptionModal );
	} );

	// Tabs pattern: arrow keys move between caption sources.
	$( document ).on( 'keydown', '.ml-caption-tab', function ( e ) {
		const $tabs = $( '.ml-caption-tab' );
		let i = $tabs.index( this );
		if ( 'ArrowRight' === e.key || 'ArrowDown' === e.key ) {
			i = ( i + 1 ) % $tabs.length;
		} else if ( 'ArrowLeft' === e.key || 'ArrowUp' === e.key ) {
			i = ( i - 1 + $tabs.length ) % $tabs.length;
		} else if ( 'Home' === e.key ) {
			i = 0;
		} else if ( 'End' === e.key ) {
			i = $tabs.length - 1;
		} else {
			return;
		}
		e.preventDefault();
		$tabs.eq( i ).trigger( 'focus' ).trigger( 'click' );
	} );

	$( document ).on( 'click', '#ml-caption-prev', function () {
		navigateCaption( -1 );
	} );

	$( document ).on( 'click', '#ml-caption-next', function () {
		navigateCaption( 1 );
	} );

	$( document ).on( 'input', '#' + EDITOR_ID, function () {
		updateCaptionOverlay( $( this ).val() );
	} );

	// wplink's URL bar and Link options dialog sit above the modal and handle
	// their own Esc; closing the caption modal underneath them would strand the
	// half-inserted link.
	function linkUiOpen() {
		return ( window.wpLink && window.wpLink.modalOpen ) ||
			$( '.mce-inline-toolbar-grp:visible' ).length > 0;
	}

	$( document ).on( 'keydown', function ( e ) {
		if ( 27 === e.which && $( '#ml-caption-modal' ).hasClass( 'is-open' ) && ! linkUiOpen() ) {
			commitCurrentSource().always( closeCaptionModal );
		}
	} );

	// Keep Tab inside whichever editor dialog is open. The caption dialog hosts
	// TinyMCE (an iframe) and wpLink, which manage their own focus, so it is only
	// trapped while focus is on our own controls.
	$( document ).on( 'keydown', '#ml-caption-modal, #ml-folder-modal, #ml-zip-modal, #ml-livid-modal', function ( e ) {
		if ( ! $( this ).hasClass( 'is-open' ) || linkUiOpen() ) {
			return;
		}
		trapFocus( $( this ), e );
	} );

	// ── "Convert to ..." install/activate dialogs ─────────────────────────── //

	let $convertOpener = null;

	// ── "Convert to..." menu ─────────────────────────────────────────────── //

	function convertMenuItems() {
		return $( '#ml-convert-menu .ml-convert-menu-item' );
	}

	function openConvertMenu( focusIndex ) {
		$( '#ml-convert-menu' ).prop( 'hidden', false );
		$( '#ml-convert-menu-toggle' ).attr( 'aria-expanded', 'true' );
		if ( null !== focusIndex ) {
			convertMenuItems().eq( focusIndex ).trigger( 'focus' );
		}
	}

	function closeConvertMenu( returnFocus ) {
		$( '#ml-convert-menu' ).prop( 'hidden', true );
		$( '#ml-convert-menu-toggle' ).attr( 'aria-expanded', 'false' );
		if ( returnFocus ) {
			$( '#ml-convert-menu-toggle' ).trigger( 'focus' );
		}
	}

	function convertMenuIsOpen() {
		return false === $( '#ml-convert-menu' ).prop( 'hidden' );
	}

	$( document ).on( 'click', '#ml-convert-menu-toggle', function ( e ) {
		// detail is 0 when Enter or Space pressed the button; only then move focus into the menu
		convertMenuIsOpen() ? closeConvertMenu( false ) : openConvertMenu( 0 === e.detail ? 0 : null );
	} );

	// pointerdown also fires for taps on iOS; capture phase so editor widgets that stop propagation can't block it
	document.addEventListener( 'pointerdown', function ( e ) {
		if ( convertMenuIsOpen() && ! $( e.target ).closest( '.ml-convert-menu' ).length ) {
			closeConvertMenu( false );
		}
	}, true );

	// A click inside the preview iframe never reaches this document, but it does blur the window
	$( window ).on( 'blur', function () {
		if ( convertMenuIsOpen() ) {
			closeConvertMenu( false );
		}
	} );

	$( document ).on( 'keydown', '.ml-convert-menu', function ( e ) {
		const $items = convertMenuItems();
		const index  = $items.index( document.activeElement );
		if ( 'Escape' === e.key && convertMenuIsOpen() ) {
			e.preventDefault();
			closeConvertMenu( true );
		} else if ( 'ArrowDown' === e.key || 'ArrowUp' === e.key ) {
			e.preventDefault();
			const step = 'ArrowDown' === e.key ? 1 : -1;
			if ( ! convertMenuIsOpen() ) {
				openConvertMenu( 1 === step ? 0 : $items.length - 1 );
			} else if ( $items.length ) {
				$items.eq( ( index + step + $items.length ) % $items.length ).trigger( 'focus' );
			}
		} else if ( 'Tab' === e.key && convertMenuIsOpen() ) {
			closeConvertMenu( false );
		}
	} );

	$( document ).on( 'focusout', '.ml-convert-menu', function ( e ) {
		if ( e.relatedTarget && ! this.contains( e.relatedTarget ) ) {
			closeConvertMenu( false );
		}
	} );

	$( document ).on( 'click', '[data-ml-convert-modal]', function () {
		// Focus goes back to the menu button when the dialog closes, since the item is hidden by then
		$convertOpener = $( this ).closest( '.ml-convert-menu' ).length ? $( '#ml-convert-menu-toggle' ) : $( this );
		closeConvertMenu( false );
		const $modal = $( '#' + $( this ).attr( 'data-ml-convert-modal' ) );
		$modal.addClass( 'is-open' );
		const $primary = $modal.find( '.button-primary' );
		( $primary.length ? $primary : $modal.find( '.button' ) ).first().trigger( 'focus' );
	} );

	function closeConvertModal() {
		$( '.ml-convert-modal.is-open' ).removeClass( 'is-open' );
		if ( $convertOpener ) {
			$convertOpener.trigger( 'focus' );
		}
	}

	$( document ).on( 'click', '[data-ml-convert-close]', closeConvertModal );

	$( document ).on( 'keydown', '.ml-convert-modal', function ( e ) {
		if ( 'Escape' === e.key ) {
			closeConvertModal();
			return;
		}
		trapFocus( $( this ), e );
	} );

	// ── Colour pickers & range sliders ────────────────────────────────────── //

	$( function () {
		if ( $.fn.tipsy ) {
			$( '.ml-tipsy' ).tipsy( { gravity: 'e', fade: true } );
			$( '.ml-tipsy-bottom' ).tipsy( { gravity: 'n', fade: true } );
		}

		// ── Image Styles live preview ─────────────────────────────────────── //

		var IMG_STYLE_PRESETS = {
			noir:     'grayscale(100%) contrast(120%)',
			silver:   'grayscale(100%) contrast(130%) brightness(105%)',
			vintage:  'sepia(55%) contrast(110%) brightness(105%)',
			golden:   'sepia(35%) saturate(150%) hue-rotate(-15deg) brightness(105%)',
			toaster:  'sepia(40%) contrast(120%) brightness(95%) saturate(110%)',
			warm:     'saturate(130%) sepia(20%)',
			cool:     'saturate(110%) hue-rotate(15deg) brightness(105%)',
			fade:     'contrast(85%) brightness(110%) saturate(80%)',
			matte:    'contrast(80%) brightness(112%) saturate(85%)',
			pastel:   'brightness(115%) saturate(75%) contrast(90%)',
			vivid:    'saturate(160%) contrast(110%)',
			crisp:    'contrast(140%) saturate(135%) brightness(102%)',
			dramatic: 'contrast(140%) brightness(95%) saturate(120%)',
			negative: 'invert(100%)'
		};
		var IMG_STYLE_SHADOW = {
			light:  '0 2px 8px rgba(0,0,0,0.15)',
			medium: '0 4px 16px rgba(0,0,0,0.25)',
			heavy:  '0 8px 30px rgba(0,0,0,0.35)'
		};

		function imgStyleVal( id ) {
			var el = document.getElementById( id );
			return el ? el.value : '';
		}

		function applyImageStylesPreview() {
			var imgs = document.querySelectorAll( '#ml-gallery-preview .ml-gallery-item img' );
			if ( ! imgs.length ) { return; }

			var filter = IMG_STYLE_PRESETS[ imgStyleVal( 'ml_gallery_filter' ) ] || '';

			var radius = parseInt( imgStyleVal( 'ml_gallery_corner_radius' ), 10 ) || 0;
			var bw     = parseInt( imgStyleVal( 'ml_gallery_border_width' ), 10 ) || 0;
			var bs     = imgStyleVal( 'ml_gallery_border_style' ) || 'solid';
			var bc     = imgStyleVal( 'ml_gallery_border_color' ) || '#dddddd';
			var shadow = IMG_STYLE_SHADOW[ imgStyleVal( 'ml_gallery_box_shadow' ) ] || '';
			var op     = parseInt( imgStyleVal( 'ml_gallery_opacity' ), 10 );
			if ( isNaN( op ) ) { op = 100; }

			var transform = [];
			var deg  = parseInt( imgStyleVal( 'ml_gallery_rotate' ), 10 ) || 0;
			var flip = imgStyleVal( 'ml_gallery_flip' ) || 'none';
			if ( deg !== 0 ) { transform.push( 'rotate(' + deg + 'deg)' ); }
			if ( flip === 'h' ) { transform.push( 'scaleX(-1)' ); }
			else if ( flip === 'v' ) { transform.push( 'scaleY(-1)' ); }
			else if ( flip === 'both' ) { transform.push( 'scale(-1,-1)' ); }
			var transformCss = transform.join( ' ' );

			imgs.forEach( function ( img ) {
				img.style.filter          = filter;
				img.style.webkitFilter    = filter;
				img.style.borderRadius    = radius > 0 ? radius + 'px' : '';
				img.style.opacity         = op < 100 ? ( op / 100 ) : '';
				img.style.transform       = transformCss;
				img.style.webkitTransform = transformCss;

				var frame = img.closest( '.ml-gallery-item' ) || img;
				frame.style.boxShadow = shadow;
				if ( bw > 0 ) {
					frame.style.border       = bw + 'px ' + bs + ' ' + bc;
					frame.style.borderRadius = radius > 0 ? radius + 'px' : '';
					if ( frame !== img ) { img.style.border = 'none'; }
				} else {
					frame.style.border       = '';
					frame.style.borderRadius = '';
					if ( frame !== img ) { img.style.border = ''; }
				}
			} );
		}

		if ( $.fn.wpColorPicker ) {
			// Iris fires no native change/input on the underlying <input>, so the
			// delegated live-preview listeners never see colour changes. Re-dispatch
			// a native change so both the arrange-grid styling and the Preview iframe
			// refresh — the setTimeout lets Iris write the value first.
			$( '.ml-gallery-color-picker' ).wpColorPicker( {
				change: function () {
					var $input = $( this );
					setTimeout( function () {
						applyImageStylesPreview();
						$input.trigger( 'change' );
					}, 0 );
				},
				clear:  function () {
					applyImageStylesPreview();
					$( this ).trigger( 'change' );
				}
			} );
		}

		// Restore every Media Styles control to its default. Each field carries its
		// default in data-default (from defaultImageStyles() in PHP), so fields that
		// add-ons register get reset too. Values are set first and the preview is
		// refreshed once, instead of once per field.
		$( document ).on( 'click', '#ml-gallery-reset-image-styles', function () {
			// Filter by name in code: a "[" inside an attribute selector is not
			// matched by every selector engine (jsdom's included).
			var $fields = $( '[data-default]' ).filter( function () {
				return 0 === String( this.name || '' ).indexOf( 'ml_gallery_image_styles[' );
			} );
			if ( ! $fields.length ) {
				return;
			}
			$fields.each( function () {
				var $field = $( this );
				var value  = String( $field.attr( 'data-default' ) );
				if ( $field.hasClass( 'ml-gallery-color-picker' ) && $.fn.wpColorPicker ) {
					// Updates the swatch and the input; Iris then fires its own change.
					$field.wpColorPicker( 'color', value );
					return;
				}
				$field.val( value );
			} );
			// One refresh for the preview, range labels and anything else listening.
			$fields.not( '.ml-gallery-color-picker' ).first().trigger( 'change' );
			$fields.filter( 'input[type="range"]' ).trigger( 'input' );
		} );

		$( document ).on( 'change input', '[name^="ml_gallery_image_styles["]', applyImageStylesPreview );
		$( document ).on( 'ml-gallery-image-added', applyImageStylesPreview );
		applyImageStylesPreview();

		$( document ).on( 'input', '.ml-gallery-range', function () {
			const $val   = $( this ).closest( '.ml-gallery-setting' ).find( '.ml-gallery-range-value' );
			const isPx   = $( this ).is( '#ml_gallery_gap, #ml_gallery_height, #ml_gallery_caption_text_size, #ml_gallery_corner_radius, #ml_gallery_border_width, #ml_gallery_frame_border_width' );
			const isMs   = $( this ).is( '#ml_gallery_autoplay_interval, #ml_gallery_pro_autoplay_interval' );
			const isPct  = $( this ).is( '#ml_gallery_opacity' );
			const custom = this.getAttribute( 'data-ml-suffix' );
			const suffix = null !== custom ? custom : ( isPx ? 'px' : ( isMs ? 'ms' : ( isPct ? '%' : '' ) ) );
			$val.text( this.value + suffix );
		} );

		$( document ).on( 'change', '#ml_gallery_autoplay, #ml_gallery_pro_autoplay', function () {
			$( '.ml-autoplay-interval-row' ).toggleClass( 'is-hidden', ! this.checked );
		} );

		$( document ).on( 'change', '#ml_gallery_download', function () {
			$( '.ml-download-sizes-promo' ).toggleClass( 'is-hidden', ! this.checked );
		} );

		$( document ).on( 'change', '#ml_gallery_load_more', function () {
			$( '.ml-gallery-load-more-batch-row' ).toggleClass( 'is-hidden', ! this.checked );
			toggleTriggerColorRows();
		} );

		$( document ).on( 'change', '#ml_gallery_caption_display', function () {
			var value = this.value;
			$( '.ml-caption-style-field' ).toggleClass( 'is-hidden', 'hidden' === value );
			$( '.ml-caption-window-only' ).toggleClass( 'is-hidden', 'hidden' === value || 'gallery' === value );
			$( '.ml-caption-gallery-only' ).toggleClass( 'is-hidden', 'hidden' === value || 'lightbox' === value );
			var layout = $( 'input[name="ml_gallery_settings[layout]"]:checked' ).val() || 'grid';
			$( '.ml-caption-align-row' ).toggleClass( 'is-hidden', 'hidden' === value || 'lightbox' === value || 'carousel' === layout );
		} );

		function toggleColumnsRow( layout ) {
			var addon       = isAddonLayout( layout );
			var hideColumns = addon || layout === 'justified' || layout === 'carousel' || layout === 'showcase';
			var hideHeight  = ( addon && ! addonLayoutSupports( layout, 'height' ) ) || layout === 'masonry' || layout === 'carousel' || layout === 'showcase';
			var hideGap     = addon || layout === 'carousel' || layout === 'showcase';
			var hideModal   = addon;
			var hideLoadMore = addon || layout === 'carousel' || layout === 'showcase';
			$( '.ml-captions-panel, .ml-image-order, .ml-image-order-notice' ).toggleClass( 'is-hidden', addon );
			$( '.ml-gallery-columns-row' ).toggleClass( 'is-hidden', hideColumns );
			$( '.ml-gallery-height-row' ).toggleClass( 'is-hidden', hideHeight );
			$( '.ml-gallery-gap-row' ).toggleClass( 'is-hidden', hideGap );
			$( '.ml-gallery-load-more-row' ).toggleClass( 'is-hidden', hideLoadMore );
			$( '.ml-gallery-load-more-batch-row' ).toggleClass(
				'is-hidden',
				hideLoadMore || ! $( '#ml_gallery_load_more' ).prop( 'checked' )
			);
			$( '.ml-show-in-modal-row' ).toggleClass( 'is-hidden', hideModal );
			$( '.ml-carousel-frame-row' ).toggleClass( 'is-hidden', layout !== 'carousel' );
			$( '.ml-expand-row' ).toggleClass( 'is-hidden', layout !== 'carousel' );
			var captionDisplay = $( '#ml_gallery_caption_display' ).val();
			$( '.ml-caption-align-row' ).toggleClass(
				'is-hidden',
				'carousel' === layout || 'hidden' === captionDisplay || 'lightbox' === captionDisplay
			);
		}

		function toggleCustomSizeRow( $select ) {
			var rowClass = $select.data( 'ml-size-select' );
			if ( ! rowClass ) {
				return;
			}
			var isCustom = 'custom' === $select.val();
			$( '.' + rowClass ).toggleClass( 'is-hidden', ! isCustom );

			var hiddenGroup = $select.closest( '.ml-window-size-group' ).hasClass( 'is-hidden' );
			var id = $select.attr( 'id' );
			$( '#' + id + '_w, #' + id + '_h' ).prop( 'required', isCustom && ! hiddenGroup );
		}

		function generateCustomSizes() {
			var jobs = [];

			$.each( [ 'gallery_size', 'lightbox_size' ], function ( i, key ) {
				var $select = $( '#ml_gallery_' + key );
				if ( 'custom' !== $select.val() ) {
					return;
				}
				if ( $select.closest( '.ml-window-size-group' ).hasClass( 'is-hidden' ) ) {
					return;
				}

				var w = parseInt( $( '#ml_gallery_' + key + '_w' ).val(), 10 );
				var h = parseInt( $( '#ml_gallery_' + key + '_h' ).val(), 10 );
				if ( ! w || ! h ) {
					return;
				}

				jobs.push( {
					w: w,
					h: h,
					crop: $( '#ml_gallery_' + key + '_crop' ).is( ':checked' ) ? 1 : 0
				} );
			} );

			if ( ! jobs.length ) {
				return;
			}

			var ids = ( $( '#ml_gallery_images' ).val() || '' )
				.split( ',' )
				.filter( function ( id ) { return id !== ''; } );
			if ( ! ids.length ) {
				return;
			}

			// One flat queue of batches across every job, so only one request
			// is ever in flight and the queue shrinks unconditionally before
			// each request resolves — this is what guarantees nextBatch()
			// terminates even if every request fails.
			var batches = [];
			$.each( jobs, function ( i, job ) {
				var remaining = ids.slice();
				while ( remaining.length ) {
					batches.push( { job: job, ids: remaining.splice( 0, 10 ) } );
				}
			} );

			var $notice = $( '.ml-save-notice' );
			var $status = $( '.ml-size-gen-status' ).removeClass( 'is-hidden' );
			var $statusText = $status.find( '.ml-size-gen-text' );
			var $spinner = $status.find( '.ml-size-gen-spinner' ).addClass( 'is-active' );
			var total = ids.length * jobs.length;
			var done = 0;
			var failed = 0;

			$notice.removeClass( 'notice-success' ).addClass( 'notice-info' )
				.find( '.ml-save-notice-text' ).addClass( 'is-hidden' );

			function nextBatch() {
				if ( ! batches.length ) {
					$spinner.removeClass( 'is-active' );
					$status.toggleClass( 'has-failures', failed > 0 );
					$notice.removeClass( 'notice-info' ).addClass( 'notice-success' )
						.find( '.ml-save-notice-text' ).removeClass( 'is-hidden' );
					$statusText.text(
						failed
							? mlGalleryAdmin.sizesFailed.replace( '%d', failed )
							: mlGalleryAdmin.sizesDone
					);
					return;
				}

				var current = batches.shift();

				$.post( ajaxurl, {
					action: 'ml_gallery_generate_sizes',
					_wpnonce: mlGalleryAdmin.sizesNonce,
					ids: current.ids,
					w: current.job.w,
					h: current.job.h,
					crop: current.job.crop
				} ).done( function ( res ) {
					if ( res && res.success ) {
						done += res.data.done;
						failed += res.data.failed;
					} else {
						failed += current.ids.length;
					}
				} ).fail( function () {
					failed += current.ids.length;
				} ).always( function () {
					$statusText.text(
						mlGalleryAdmin.sizesProgress
							.replace( '%1$d', done + failed )
							.replace( '%2$d', total )
					);
					nextBatch();
				} );
			}

			nextBatch();
		}

		function toggleCaptionLightboxOptions( layout, openInLightbox ) {
			var hide    = isAddonLayout( layout ) || layout === 'carousel' || layout === 'showcase' || ! openInLightbox;
			var $select = $( '#ml_gallery_caption_display' );
			if ( ! $select.length ) {
				return;
			}
			if ( hide && ( $select.val() === 'both' || $select.val() === 'lightbox' ) ) {
				$select.val( 'gallery' ).trigger( 'change' );
			}
			$select.find( 'option[value="both"], option[value="lightbox"]' ).prop( { disabled: hide, hidden: hide } );
		}

		function toggleLightboxSections( layout, openInLightbox ) {
			var isInlineLayout = layout === 'carousel' || layout === 'showcase';
			var hide = isAddonLayout( layout ) || ( ! isInlineLayout && ! openInLightbox );
			$( '.ml-lightbox-settings-group, .ml-lightbox-only-panel, .ml-window-size-group' ).toggleClass( 'is-hidden', hide );
			$( '[data-ml-size-select]' ).each( function () {
				toggleCustomSizeRow( $( this ) );
			} );
		}

		function toggleButtonSettingsPanel( layout, openInLightbox ) {
			var hide = isAddonLayout( layout ) || ! openInLightbox;
			$( '.ml-button-settings-group' ).toggleClass( 'is-hidden', hide );
		}

		function toggleTriggerColorRows( modeOverride ) {
			var layout = $( 'input[name="ml_gallery_settings[layout]"]:checked' ).val() || 'grid';
			var openInLightbox = $( '#ml_gallery_open_in_lightbox' ).prop( 'checked' );
			var isGridLike = ! isAddonLayout( layout ) && layout !== 'carousel' && layout !== 'showcase';
			var available = ! isAddonLayout( layout ) && openInLightbox;
			var loadMore = isGridLike && $( '#ml_gallery_load_more' ).prop( 'checked' );
			var select = document.querySelector( '.ml-trigger-select' );
			var mode = modeOverride || ( select ? select.value : 'image' );
			$( '.ml-button-colors-row' ).toggleClass( 'is-hidden', ! ( ( available && mode === 'button' ) || loadMore ) );
			$( '.ml-icon-colors-row' ).toggleClass( 'is-hidden', ! ( available && mode === 'icon' ) );
		}

		const $checkedLayout = $( 'input[name="ml_gallery_settings[layout]"]:checked' );
		if ( $checkedLayout.length ) {
			var $openInLightbox = $( '#ml_gallery_open_in_lightbox' );
			toggleColumnsRow( $checkedLayout.val() );
			toggleCaptionLightboxOptions( $checkedLayout.val(), $openInLightbox.prop( 'checked' ) );
			toggleLightboxSections( $checkedLayout.val(), $openInLightbox.prop( 'checked' ) );
			toggleButtonSettingsPanel( $checkedLayout.val(), $openInLightbox.prop( 'checked' ) );
			toggleTriggerColorRows();
		}

		if ( 'undefined' !== typeof mlGalleryAdmin && '1' === mlGalleryAdmin.justSaved ) {
			generateCustomSizes();
		}

		$( '[data-ml-size-select]' ).each( function () {
			toggleCustomSizeRow( $( this ) );
		} );

		// Saving an add-on layout forces these three. Mirror that while one is selected, so
		// Arrange and the preview agree, and put the user's values back if they leave unsaved.
		var addonSnapshot = null;

		function setSelect( $select, value ) {
			if ( $select.val() !== value ) {
				$select.val( value ).trigger( 'change' );
			}
		}

		function enterAddonLayout() {
			if ( ! addonSnapshot ) {
				addonSnapshot = {
					lightbox: $( '#ml_gallery_open_in_lightbox' ).prop( 'checked' ),
					order:    $( '#ml_gallery_image_order' ).val(),
					captions: $( '#ml_gallery_caption_display' ).val()
				};
			}
			$( '#ml_gallery_open_in_lightbox' ).prop( 'checked', false );
			setSelect( $( '#ml_gallery_image_order' ), 'manual' );
			setSelect( $( '#ml_gallery_caption_display' ), 'hidden' );
		}

		function leaveAddonLayout() {
			if ( ! addonSnapshot ) {
				return;
			}
			var $captions = $( '#ml_gallery_caption_display' );
			$( '#ml_gallery_open_in_lightbox' ).prop( 'checked', addonSnapshot.lightbox );
			setSelect( $( '#ml_gallery_image_order' ), addonSnapshot.order );
			// The add-on layout disabled these options, and .val() reads a disabled selection as null.
			$captions.find( 'option' ).prop( { disabled: false, hidden: false } );
			setSelect( $captions, addonSnapshot.captions );
			addonSnapshot = null;
		}

		$( document ).on( 'change', 'input[name="ml_gallery_settings[layout]"]', function () {
			if ( isAddonLayout( this.value ) ) {
				enterAddonLayout();
			} else {
				leaveAddonLayout();
			}
			var openInLightbox = $( '#ml_gallery_open_in_lightbox' ).prop( 'checked' );
			toggleColumnsRow( this.value );
			toggleCaptionLightboxOptions( this.value, openInLightbox );
			toggleLightboxSections( this.value, openInLightbox );
			toggleButtonSettingsPanel( this.value, openInLightbox );
			toggleTriggerColorRows();
		} );

		$( document ).on( 'change', '[data-ml-size-select]', function () {
			toggleCustomSizeRow( $( this ) );
		} );

		$( document ).on( 'change', '#ml_gallery_open_in_lightbox', function () {
			var layout = $( 'input[name="ml_gallery_settings[layout]"]:checked' ).val() || 'grid';
			toggleCaptionLightboxOptions( layout, this.checked );
			toggleLightboxSections( layout, this.checked );
			toggleButtonSettingsPanel( layout, this.checked );
			toggleTriggerColorRows();
		} );

		var triggerRoot = document.querySelector( '.ml-trigger-mode' );
		if ( triggerRoot && window.mlLightboxTrigger ) {
			var applyTriggerSubfields = function ( mode ) {
				$( '.ml-button-text-row' ).toggleClass( 'is-hidden', mode !== 'button' );
				$( '.ml-button-position-row' ).toggleClass( 'is-hidden', mode === 'image' );
				toggleTriggerColorRows( mode );
			};
			window.mlLightboxTrigger.initTriggerMode( triggerRoot, function ( mode ) {
				applyTriggerSubfields( mode );
				$( triggerRoot ).find( '.ml-trigger-show' ).trigger( 'change' );
			} );
			var triggerSelect = triggerRoot.querySelector( '.ml-trigger-select' );
			if ( triggerSelect ) {
				applyTriggerSubfields( triggerSelect.value );
			}
		}
	} );

	// ── Settings sidebar accordion ────────────────────────────────────────── //

	$( function () {
		var $sidebar = $( '.ml-gallery-sidebar' );
		if ( ! $sidebar.length ) {
			return;
		}

		var $panels = $sidebar.find( '.ml-gallery-sidebar-panel' );
		var chevron = '<span class="ml-accordion-chevron" aria-hidden="true">' +
			'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" ' +
			'stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">' +
			'<polyline points="6 9 12 15 18 9"/></svg></span>';

		$panels.each( function () {
			var $header = $( this ).children( 'h3' ).first();
			if ( ! $header.length ) {
				return;
			}
			var $btn = $( '<button type="button" class="ml-accordion-toggle" aria-expanded="false">' )
				.text( $header.text() )
				.append( chevron );
			$header.empty().append( $btn );
		} );

		$sidebar.addClass( 'is-accordion' );

		function openPanel( $panel ) {
			$panels.removeClass( 'is-open' )
				.find( '.ml-accordion-toggle' ).attr( 'aria-expanded', 'false' );
			$panel.addClass( 'is-open' )
				.find( '.ml-accordion-toggle' ).attr( 'aria-expanded', 'true' );
		}

		function firstVisiblePanel() {
			return $panels.not( '.is-hidden' ).first();
		}

		openPanel( firstVisiblePanel() );

		$sidebar.on( 'click', '.ml-accordion-toggle', function () {
			var $panel = $( this ).closest( '.ml-gallery-sidebar-panel' );
			if ( $panel.hasClass( 'is-open' ) ) {
				$panel.removeClass( 'is-open' );
				$( this ).attr( 'aria-expanded', 'false' );
			} else {
				openPanel( $panel );
			}
		} );

		$( document ).on( 'change',
			'input[name="ml_gallery_settings[layout]"], #ml_gallery_open_in_lightbox',
			function () {
				window.setTimeout( function () {
					if ( ! $panels.filter( '.is-open' ).not( '.is-hidden' ).length ) {
						var $fallback = firstVisiblePanel();
						if ( $fallback.length ) {
							openPanel( $fallback );
						}
					}
				}, 0 );
			}
		);
	} );

	// ── Drag-to-reorder ───────────────────────────────────────────────────── //

	$( function () {
		$( '#ml-gallery-preview' ).sortable( {
			items : '.ml-gallery-item',
			cursor: 'move',
			update: function () {
				syncHiddenField();
			},
		} );
	} );

	// ── Keyboard / single-pointer reorder (WCAG 2.1.1, 2.5.7) ─────────────── //

	const arrowLeftSVG  = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="15 18 9 12 15 6"/></svg>';
	const arrowRightSVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="9 18 15 12 9 6"/></svg>';

	function addMoveButtons() {
		$( '#ml-gallery-preview .ml-gallery-item' ).each( function () {
			if ( $( this ).children( '.ml-gallery-move' ).length ) {
				return;
			}
			$( '<div class="ml-gallery-move"></div>' )
				.append( $( '<button type="button" class="ml-gallery-move-btn" data-move="-1"></button>' )
					.attr( 'aria-label', i18n( 'moveEarlierLabel', 'Move earlier' ) ).html( arrowLeftSVG ) )
				.append( $( '<button type="button" class="ml-gallery-move-btn" data-move="1"></button>' )
					.attr( 'aria-label', i18n( 'moveLaterLabel', 'Move later' ) ).html( arrowRightSVG ) )
				.appendTo( this );
		} );
		updateMoveButtons();
	}

	function updateMoveButtons() {
		const $items = $( '#ml-gallery-preview .ml-gallery-item' );
		$items.each( function ( i ) {
			$( this ).find( '.ml-gallery-move-btn[data-move="-1"]' ).prop( 'disabled', 0 === i );
			$( this ).find( '.ml-gallery-move-btn[data-move="1"]' ).prop( 'disabled', i === $items.length - 1 );
		} );
	}

	$( document ).on( 'click', '.ml-gallery-move-btn', function ( e ) {
		e.preventDefault();
		const dir   = parseInt( $( this ).attr( 'data-move' ), 10 );
		const $item = $( this ).closest( '.ml-gallery-item' );
		const $to   = dir < 0 ? $item.prev( '.ml-gallery-item' ) : $item.next( '.ml-gallery-item' );
		if ( ! $to.length ) {
			return;
		}
		if ( dir < 0 ) {
			$item.insertBefore( $to );
		} else {
			$item.insertAfter( $to );
		}
		syncHiddenField();

		const $items = $( '#ml-gallery-preview .ml-gallery-item' );
		const pos    = $items.index( $item ) + 1;
		speak( i18n( 'movedLabel', 'Moved to position %1$d of %2$d.' )
			.replace( '%1$d', pos ).replace( '%2$d', $items.length ) );

		// Keep focus on the same control; if it is now disabled, use its sibling.
		let $focus = $( this );
		if ( $focus.prop( 'disabled' ) ) {
			$focus = $item.find( '.ml-gallery-move-btn' ).not( ':disabled' ).first();
		}
		$focus.trigger( 'focus' );
	} );

	// Every add path ends with syncHiddenField(), which fires images-changed once per
	// batch, so a 300-image import refreshes the buttons once rather than 300 times.
	$( document ).on( 'ml-gallery:images-changed', addMoveButtons );
	$( addMoveButtons );

	// ── Image order ───────────────────────────────────────────────────────── //

	// Add-on layouts (the ml_gallery_layouts filter) manage themselves: none of the grid,
	// lightbox, caption or image-order controls apply to them.
	function isAddonLayout( layout ) {
		return 'undefined' !== typeof mlGalleryAdmin
			&& Array.isArray( mlGalleryAdmin.addonLayouts )
			&& -1 !== mlGalleryAdmin.addonLayouts.indexOf( layout );
	}

	// Controls an add-on layout keeps through 'supports' in the ml_gallery_layouts filter.
	function addonLayoutSupports( layout, feature ) {
		var map = 'undefined' !== typeof mlGalleryAdmin ? mlGalleryAdmin.addonLayoutSupports : null;
		return !! ( map && Array.isArray( map[ layout ] ) && -1 !== map[ layout ].indexOf( feature ) );
	}

	const filenameCollator = new Intl.Collator( 'en', { numeric: true, sensitivity: 'base' } );

	function applyImageOrder() {
		const order  = $( '#ml_gallery_image_order' ).val() || 'manual';
		const $grid  = $( '#ml-gallery-preview' );
		const $items = $grid.find( '.ml-gallery-item' );
		const sorted = 'manual' !== order && 'random' !== order;

		if ( ! sorted ) {
			$items.css( 'order', '' );
		} else {
			const items    = $items.get();
			const domIndex = new Map();
			items.forEach( function ( el, i ) {
				domIndex.set( el, i );
			} );

			items.slice().sort( function ( a, b ) {
				let cmp;
				if ( 'newest' === order || 'oldest' === order ) {
					const da = parseInt( a.getAttribute( 'data-date' ), 10 ) || 0;
					const db = parseInt( b.getAttribute( 'data-date' ), 10 ) || 0;
					cmp = da === db ? 0 : ( da < db ? -1 : 1 );
					if ( 'newest' === order ) {
						cmp = -cmp;
					}
				} else {
					const fa = ( a.getAttribute( 'data-filename' ) || '' ).toLowerCase();
					const fb = ( b.getAttribute( 'data-filename' ) || '' ).toLowerCase();
					cmp = filenameCollator.compare( fa, fb );
					if ( 'ztoa' === order ) {
						cmp = -cmp;
					}
				}
				return 0 !== cmp ? cmp : domIndex.get( a ) - domIndex.get( b );
			} ).forEach( function ( el, i ) {
				el.style.order = i;
			} );
		}

		if ( $grid.data( 'ui-sortable' ) ) {
			$grid.sortable( 'manual' === order ? 'enable' : 'disable' );
		}
		$grid.toggleClass( 'is-order-locked', 'manual' !== order );
		$( '.ml-add-position' ).toggleClass( 'is-hidden', 'manual' !== order );

		let text = '';
		if ( 'random' === order ) {
			text = mlGalleryAdmin.orderNoticeRandom;
		} else if ( 'manual' !== order ) {
			text = mlGalleryAdmin.orderNoticeSorted
				.replace( '%s', $( '#ml_gallery_image_order option:selected' ).text() );
		}
		$( '.ml-image-order-notice' ).text( text ).prop( 'hidden', ! text );
	}

	// ── Colour picker button names (WCAG 4.1.2) ───────────────────────────── //

	// wpColorPicker's swatch button is always named "Select Color", so every
	// picker on the page sounds identical. Prefix it with the field's label.
	$( function () {
		setTimeout( function () {
			$( '.ml-gallery-color-picker' ).each( function () {
				const id     = this.id;
				const $label = id ? $( 'label[for="' + id + '"]' ).first() : $();
				const name   = $label.length ? $label.text().trim() : '';
				const $btn   = $( this ).closest( '.wp-picker-container' ).find( '.wp-color-result' );
				if ( name && $btn.length ) {
					$btn.attr( 'aria-label', name + ': ' + ( $btn.find( '.wp-color-result-text' ).text().trim() || $btn.text().trim() ) );
				}
			} );
		}, 0 );

		// Initial pressed state for the Preview/Arrange and viewport toggles.
		$( '.ml-mode-btn, .ml-viewport-btn' ).each( function () {
			$( this ).attr( 'aria-pressed', String( $( this ).hasClass( 'is-active' ) ) );
		} );

		// Announce the post-redirect save result; a static notice is not read out.
		const $saved = $( '.ml-save-notice .ml-save-notice-text, .ml-lightbox-content > .notice-success p' ).first();
		if ( $saved.length ) {
			setTimeout( function () { speak( $saved.text().trim() ); }, 500 );
		}
	} );

	$( document ).on( 'change', '#ml_gallery_image_order', applyImageOrder );
	$( document ).on( 'ml-gallery:images-changed', applyImageOrder );
	$( function () {
		applyImageOrder();
	} );

	// ── Live preview: Preview ⇄ Arrange ─────────────────────────────────── //
	( function () {
		const $modes = $( '.ml-gallery-preview-modes' );
		if ( ! $modes.length || typeof wp === 'undefined' || ! wp.apiFetch ) {
			return;
		}
		const $frame = $modes.find( '.ml-gallery-preview-frame' );
		const $main = $modes.closest( '.ml-gallery-main' );
		let refreshTimer = null;
		let lastRequested = 0;

		function isInlineLayout() {
			const layout = $( 'input[name="ml_gallery_settings[layout]"]:checked' ).val() || 'grid';
			return 'carousel' === layout || 'showcase' === layout || isAddonLayout( layout );
		}

		function clearAutoHeight() {
			$frame.removeClass( 'is-auto-height' ).css( 'height', '' );
			$main.removeClass( 'is-auto-height' );
		}

		function sizeFrameToContent() {
			if ( ! isInlineLayout() || $modes.attr( 'data-mode' ) !== 'preview' ) {
				clearAutoHeight();
				return;
			}
			let height = 0;
			try {
				height = $frame[ 0 ].contentDocument.body.scrollHeight;
			} catch ( e ) {
				return;
			}
			if ( ! height ) { return; }
			$frame.addClass( 'is-auto-height' ).css( 'height', Math.ceil( height ) + 'px' );
			$main.addClass( 'is-auto-height' );
		}

		$frame.on( 'load', sizeFrameToContent );

		function currentGalleryInstance() {
			try {
				const doc = $frame[ 0 ].contentDocument;
				if ( ! doc || doc.querySelector( '.lg-container.lg-inline' ) ) { return null; }
				const el = doc.querySelector( '.ml-gallery-container' );
				return ( el && el._mlLgInstance ) || null;
			} catch ( e ) {
				return null;
			}
		}

		function restoreLightbox( index, stamp ) {
			let tries = 0;
			( function poll() {
				if ( stamp !== lastRequested || $modes.attr( 'data-mode' ) !== 'preview' ) { return; }
				const inst = currentGalleryInstance();
				if ( inst && typeof inst.openGallery === 'function' ) {
					const count = ( inst.galleryItems && inst.galleryItems.length ) || 0;
					if ( ! count ) { return; }
					const target = Math.max( 0, Math.min( index, count - 1 ) );
					const s = inst.settings || {};
					const bd = s.backdropDuration;
					const sa = s.startAnimationDuration;
					s.backdropDuration = 0;
					s.startAnimationDuration = 0;
					inst.openGallery( target );
					setTimeout( function () {
						s.backdropDuration = bd;
						s.startAnimationDuration = sa;
					}, 60 );
					return;
				}
				if ( ++tries < 40 ) { setTimeout( poll, 50 ); }
			} )();
		}

		function renderPreview() {
			const state = collectGalleryState();
			const openInst = currentGalleryInstance();
			const reopenAt = ( openInst && openInst.lgOpened ) ? openInst.index : null;
			const stamp = ++lastRequested;
			wp.apiFetch( {
				path: '/ml-slider-lightbox/v1/gallery/preview',
				method: 'POST',
				data: state,
			} ).then( function ( res ) {
				if ( stamp !== lastRequested ) { return; }
				if ( reopenAt !== null ) {
					$frame.one( 'load', function () { restoreLightbox( reopenAt, stamp ); } );
				}
				$frame[ 0 ].srcdoc = res.html;
			} ).catch( function () { /* leave the previous frame visible */ } );
		}

		function schedulePreview() {
			if ( $modes.attr( 'data-mode' ) !== 'preview' ) { return; }
			clearTimeout( refreshTimer );
			refreshTimer = setTimeout( renderPreview, 300 );
		}

		let cssTimer = null;
		let lastCssRequested = 0;

		function previewStyleEl() {
			try {
				return $frame[ 0 ].contentDocument.getElementById( 'ml-preview-inline-css' );
			} catch ( e ) {
				return null;
			}
		}

		function patchPreviewCss() {
			const state = collectGalleryState();
			if ( ! previewStyleEl() ) { renderPreview(); return; }
			state.css_only = 1;
			const stamp = ++lastCssRequested;
			wp.apiFetch( {
				path: '/ml-slider-lightbox/v1/gallery/preview',
				method: 'POST',
				data: state,
			} ).then( function ( res ) {
				if ( stamp !== lastCssRequested ) { return; }
				const el = previewStyleEl();
				if ( el ) { el.textContent = res.css || ''; }
			} ).catch( function () { /* keep the current styles */ } );
		}

		function schedulePreviewCss() {
			if ( $modes.attr( 'data-mode' ) !== 'preview' ) { return; }
			clearTimeout( cssTimer );
			cssTimer = setTimeout( patchPreviewCss, 200 );
		}

		function setMode( mode ) {
			$modes.attr( 'data-mode', mode );
			$modes.find( '.ml-mode-btn' ).each( function () {
				const on = $( this ).data( 'mode-target' ) === mode;
				$( this ).toggleClass( 'is-active', on ).attr( 'aria-pressed', String( on ) );
			} );
			if ( mode === 'preview' ) {
				renderPreview();
			} else {
				clearAutoHeight();
			}
		}

		$modes.on( 'click', '.ml-mode-btn', function () {
			setMode( $( this ).data( 'mode-target' ) );
		} );

		$modes.on( 'click', '.ml-viewport-btn', function () {
			const viewport = $( this ).data( 'viewport-target' );
			$modes.attr( 'data-viewport', viewport );
			$modes.find( '.ml-viewport-btn' ).each( function () {
				const on = $( this ).data( 'viewport-target' ) === viewport;
				$( this ).toggleClass( 'is-active', on ).attr( 'aria-pressed', String( on ) );
			} );
			if ( $modes.attr( 'data-mode' ) === 'preview' ) { renderPreview(); }
		} );

		const appearanceNeedsRender = [
			'ml_gallery_appearance[caption_transition]',
			'ml_gallery_appearance[caption_position]',
			'ml_gallery_appearance[caption_hover_reveal]',
		];
		$( document ).on( 'change input', '[name^="ml_gallery_settings["],[name^="ml_gallery_appearance["],[name^="ml_gallery_image_styles["],[name^="ml_gallery_pro_settings["]', function ( e ) {
			const name = ( e.target && e.target.name ) || '';
			if ( /^ml_gallery_(image_styles|appearance)\[/.test( name ) && appearanceNeedsRender.indexOf( name ) === -1 ) {
				schedulePreviewCss();
			} else {
				schedulePreview();
			}
		} );
		$( document ).on( 'ml-gallery:images-changed', schedulePreview );

		setMode( $modes.attr( 'data-mode' ) );
	} )();

	// ── Video items ───────────────────────────────────────────────────────── //

	// The video settings only mean anything once the gallery holds a video, and
	// items are added client-side, so re-check whenever the item list changes.
	function toggleVideoSettings() {
		$( '.ml-video-settings' ).toggleClass( 'is-hidden', ! $( '.ml-gallery-item--video' ).length );
	}

	// Browsers block unmuted autoplay, so surface that as soon as either autoplay
	// toggle is on rather than letting playback fail silently.
	function toggleMuteNote() {
		const autoplays = $( '#ml_gallery_video_autoplay' ).is( ':checked' )
			|| $( '#ml_gallery_video_autoplay_each' ).is( ':checked' );

		$( '.ml-video-mute-note' ).toggleClass( 'is-hidden', ! autoplays );
	}

	$( document ).on( 'change', '#ml_gallery_video_autoplay, #ml_gallery_video_autoplay_each', toggleMuteNote );

	$( document ).on( 'change', '#ml_gallery_counter', function() {
		$( '.ml-jump-to-slide-row' ).toggleClass( 'is-hidden', ! this.checked );
	} );
	$( document ).on( 'change', '#ml_gallery_thumbnails', function() {
		$( '.ml-thumb-numbers-row' ).toggleClass( 'is-hidden', ! this.checked );
	} );
	$( document ).on( 'ml-gallery:images-changed ml-gallery-image-added', toggleVideoSettings );

	// Poster picker. Every video tile carries one, and the caption modal hosts a
	// second copy for whichever item it is showing.
	let posterFrame  = null;
	let $posterItem  = null;
	let $posterTarget = null;

	// The modal's copy sits outside the grid, so it falls back to the item the
	// modal is showing.
	function posterItemFor( $button ) {
		const $tile = $button.closest( '.ml-gallery-item' );

		return $tile.length ? $tile : $posterItem;
	}

	function syncPosterControl() {
		const $control = $( '#ml-caption-modal .ml-poster-control' );
		const isVideo  = $posterItem && $posterItem.hasClass( 'ml-gallery-item--video' );

		$control.toggleClass( 'is-hidden', ! isVideo );

		if ( ! isVideo ) {
			return;
		}

		const hasPoster = !! $posterItem.find( '.ml-gallery-poster-input' ).val();
		$control.find( '.ml-gallery-poster-clear' ).toggleClass( 'is-hidden', ! hasPoster );
	}

	function syncPosterItem( $item ) {
		const hasPoster = !! $item.find( '.ml-gallery-poster-input' ).val();

		$item.find( '.ml-poster-control .ml-gallery-poster-clear' ).toggleClass( 'is-hidden', ! hasPoster );

		if ( $posterItem && $item.is( $posterItem ) ) {
			syncPosterControl();
		}
	}

	$( document ).on( 'ml-gallery:caption-item', function ( event, id, $item ) {
		$posterItem = $item && $item.length ? $item : null;
		syncPosterControl();
	} );

	$( document ).on( 'click', '.ml-gallery-poster-pick', function ( event ) {
		event.preventDefault();

		$posterTarget = posterItemFor( $( this ) );

		if ( ! $posterTarget || ! $posterTarget.length ) {
			return;
		}

		if ( ! posterFrame ) {
			posterFrame = wp.media( {
				title   : mlGalleryAdmin.posterTitle,
				button  : { text: mlGalleryAdmin.posterButton },
				multiple: false,
				library : { type: 'image' },
			} );

			posterFrame.on( 'select', function () {
				if ( ! $posterTarget || ! $posterTarget.length ) {
					return;
				}

				const attachment = posterFrame.state().get( 'selection' ).first().toJSON();
				const thumb      = ( attachment.sizes && attachment.sizes.medium )
					? attachment.sizes.medium.url
					: attachment.url;

				$posterTarget.find( '.ml-gallery-poster-input' ).val( attachment.id ).trigger( 'change' );
				$posterTarget.find( '> img' ).attr( 'src', thumb );

				if ( $posterItem && $posterTarget.is( $posterItem ) ) {
					$( '#ml-caption-preview-img' ).attr( 'src', thumb );
				}

				syncPosterItem( $posterTarget );
			} );
		}

		posterFrame.open();
	} );

	// Clearing empties the input, which the save path reads as "no override", so
	// the item falls back to its own cover art.
	$( document ).on( 'click', '.ml-gallery-poster-clear', function ( event ) {
		event.preventDefault();

		const $item = posterItemFor( $( this ) );

		if ( ! $item || ! $item.length ) {
			return;
		}

		const $input   = $item.find( '.ml-gallery-poster-input' );
		const fallback = $input.attr( 'data-fallback-thumb' );

		$input.val( '' ).trigger( 'change' );

		if ( fallback ) {
			$item.find( '> img' ).attr( 'src', fallback );

			if ( $posterItem && $item.is( $posterItem ) ) {
				$( '#ml-caption-preview-img' ).attr( 'src', fallback );
			}
		}

		syncPosterItem( $item );
	} );

	// Videos usually arrive with no cover art, so the editor grabs a frame from the
	// file itself and stores it as that video's poster. One at a time: decoding
	// several videos at once stalls the page.
	const frameQueue = [];
	let frameBusy    = false;

	function queueFrameCapture( $item ) {
		const src = $item.attr( 'data-video-src' );

		if ( ! src ) {
			return;
		}

		// Dropping the attribute keeps a later scan from queueing the same item twice.
		$item.removeAttr( 'data-video-src' );

		// A canvas cannot read a frame from another origin, which also rules out the
		// remote videos an add-on stores as a file-less attachment.
		if ( new URL( src, window.location.href ).origin !== window.location.origin ) {
			return;
		}

		frameQueue.push( { id: parseInt( $item.attr( 'data-id' ), 10 ), src: src, $item: $item } );
		runFrameQueue();
	}

	function runFrameQueue() {
		// Chrome will not load a video while its tab is hidden, so hold the queue
		// until the editor is on screen rather than timing every capture out.
		if ( frameBusy || ! frameQueue.length || document.hidden ) {
			return;
		}

		frameBusy = true;
		const job = frameQueue.shift();

		grabFrame( job.src ).then( function ( blob ) {
			return uploadFrame( job.id, blob );
		} ).then( function ( url ) {
			if ( url ) {
				job.$item.find( 'img' ).attr( 'src', url );
				job.$item.find( '.ml-gallery-poster-input' ).attr( 'data-fallback-thumb', url );
			}
		} ).catch( function () {
			// A codec the browser cannot decode just keeps the placeholder.
		} ).then( function () {
			frameBusy = false;
			runFrameQueue();
		} );
	}

	function grabFrame( src ) {
		return new Promise( function ( resolve, reject ) {
			const video   = document.createElement( 'video' );
			const giveUp  = setTimeout( function () {
				done();
				reject();
			}, 30000 );

			function done() {
				clearTimeout( giveUp );
				video.removeAttribute( 'src' );
				video.load();
			}

			function capture() {
				drawFrame( video ).then( resolve, reject );
				done();
			}

			video.muted       = true;
			video.playsInline = true;
			video.preload     = 'auto';

			video.addEventListener( 'loadeddata', function () {
				// The opening frame of a video is very often black.
				const duration = isFinite( video.duration ) ? video.duration : 0;
				const target   = duration ? Math.min( 1, duration / 2 ) : 0;

				if ( target > 0.01 ) {
					video.currentTime = target;
					return;
				}

				capture();
			} );

			video.addEventListener( 'seeked', capture );
			video.addEventListener( 'error', function () {
				done();
				reject();
			} );

			video.src = src;
			video.load();
		} );
	}

	function drawFrame( video ) {
		const width  = video.videoWidth || 0;
		const height = video.videoHeight || 0;

		if ( ! width || ! height ) {
			return Promise.reject();
		}

		const scale   = Math.min( 1, 1280 / width );
		const canvas  = document.createElement( 'canvas' );
		canvas.width  = Math.round( width * scale );
		canvas.height = Math.round( height * scale );

		return new Promise( function ( resolve, reject ) {
			canvas.getContext( '2d' ).drawImage( video, 0, 0, canvas.width, canvas.height );
			canvas.toBlob( function ( blob ) {
				if ( blob ) {
					resolve( blob );
				} else {
					reject();
				}
			}, 'image/jpeg', 0.82 );
		} );
	}

	function uploadFrame( id, blob ) {
		const fd = new FormData();
		fd.append( 'action', 'ml_gallery_video_poster' );
		fd.append( '_wpnonce', mlGalleryAdmin.folderNonce );
		fd.append( 'id', id );
		fd.append( 'poster', blob, 'poster.jpg' );

		return $.ajax( {
			url        : ajaxurl,
			method     : 'POST',
			data       : fd,
			processData: false,
			contentType: false,
		} ).then( function ( res ) {
			return ( res && res.success && res.data ) ? res.data.url : '';
		} );
	}

	function scanForFrameCaptures() {
		$( '#ml-gallery-preview .ml-gallery-item[data-video-src]' ).each( function () {
			queueFrameCapture( $( this ) );
		} );
	}

	$( document ).on( 'ml-gallery-image-added', scanForFrameCaptures );
	document.addEventListener( 'visibilitychange', runFrameQueue );

	$( function () {
		toggleVideoSettings();
		toggleMuteNote();
		scanForFrameCaptures();
	} );

} )( jQuery );

if ( typeof module !== 'undefined' && module.exports ) {
	module.exports = { collectGalleryState: collectGalleryState };
}
