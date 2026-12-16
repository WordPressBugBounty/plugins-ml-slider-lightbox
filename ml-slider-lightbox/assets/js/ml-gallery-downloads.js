/**
 * MetaSlider Downloads gallery item: the settings modal, the tile's Configure
 * button and file details in the caption modal.
 *
 * @since 2.40.0
 */
( function ( $ ) {
	'use strict';

	const strings = window.mlGalleryDownloads || {};
	const CAPTION_EDITOR_ID = 'ml-gallery-caption-editor';
	let editId = 0;
	let request = null;

	// Select2 on the pickers; files are searched over AJAX and a pick becomes an option, keeping pick order.
	function initSelects() {
		if ( ! $.fn.select2 ) {
			return;
		}
		const $modal = $( '#ml-downloads-modal' );

		$( '#ml-downloads-files' ).not( '.select2-hidden-accessible' ).select2( {
			dropdownParent: $modal,
			width: '100%',
			placeholder: strings.searchFiles,
			minimumInputLength: 2,
			language: { inputTooShort: function () { return strings.inputTooShort; } },
			ajax: {
				url: window.ajaxurl,
				type: 'POST',
				dataType: 'json',
				delay: 250,
				data: function ( params ) {
					return { action: 'ml_gallery_downloads_search', _wpnonce: strings.nonce, term: params.term || '' };
				},
				processResults: function ( res ) {
					const list = ( res && res.success && res.data ) || [];
					return { results: list.map( function ( p ) { return { id: String( p.id ), text: p.title }; } ) };
				},
			},
		} );

		$modal.find( '.ml-downloads-terms' ).not( '.select2-hidden-accessible' ).select2( {
			dropdownParent: $modal,
			width: '100%',
			placeholder: strings.pickTerms,
		} );
	}

	function showPanel() {
		const source = $( '#ml-downloads-source' ).val() || 'taxonomies';
		$( '#ml-downloads-modal .ml-downloads-panel' ).each( function () {
			$( this ).prop( 'hidden', $( this ).attr( 'data-source' ) !== source );
		} );
		// Picked files are all shown.
		$( '#ml-downloads-modal .ml-downloads-limit' ).prop( 'hidden', 'selected' === source );
	}

	function open( id, state ) {
		// Without MetaSlider Downloads the popup only offers to install or activate it.
		if ( ! strings.active ) {
			$( '#ml-downloads-modal' ).addClass( 'is-open' );
			// The dialog takes focus, not a button, so nothing shows a focus ring on open.
			$( '#ml-downloads-inner' ).trigger( 'focus' );
			return;
		}

		const s = ( state && state.settings ) || {};
		editId = id || 0;

		$( '#ml-downloads-source' ).val( s.source || 'taxonomies' );
		// An array when none are picked (PHP's empty array).
		const picked = ( s.taxonomies && ! Array.isArray( s.taxonomies ) ) ? s.taxonomies : {};
		$( '#ml-downloads-modal .ml-downloads-terms' ).each( function () {
			$( this ).val( ( picked[ $( this ).attr( 'data-taxonomy' ) ] || [] ).map( String ) ).trigger( 'change' );
		} );
		// A tile saved with a sort that no longer exists, such as "Order picked", falls back to date.
		const orderby = $( '#ml-downloads-orderby option' ).filter( function () {
			return this.value === s.orderby;
		} ).length ? s.orderby : 'date';
		$( '#ml-downloads-orderby' ).val( orderby );
		$( '#ml-downloads-order' ).val( s.order || 'DESC' );
		$( '#ml-downloads-limit' ).val( s.limit || 12 );

		const $files = $( '#ml-downloads-files' ).empty();
		$.each( ( state && state.titles ) || [], function ( i, p ) {
			$files.append( new Option( p.title, String( p.id ), true, true ) );
		} );
		$files.trigger( 'change' );
		$( '#ml-downloads-status' ).text( '' );
		$( '#ml-downloads-save' ).text( editId ? strings.update : strings.add );

		showPanel();
		$( '#ml-downloads-modal' ).addClass( 'is-open' );
		initSelects();
		$( '#ml-downloads-source' ).trigger( 'focus' );
	}

	function close() {
		if ( request ) {
			request.abort();
			request = null;
		}
		$( '#ml-downloads-modal' ).removeClass( 'is-open' );
		$( '#ml-gallery-add-images' ).trigger( 'focus' );
	}

	function collect() {
		const taxonomies = {};
		$( '#ml-downloads-modal .ml-downloads-terms' ).each( function () {
			const ids = $( this ).val() || [];
			if ( ids.length ) {
				taxonomies[ $( this ).attr( 'data-taxonomy' ) ] = ids;
			}
		} );
		return {
			source: $( '#ml-downloads-source' ).val() || 'taxonomies',
			downloads: $( '#ml-downloads-files' ).val() || [],
			taxonomies: taxonomies,
			orderby: $( '#ml-downloads-orderby' ).val(),
			order: $( '#ml-downloads-order' ).val(),
			limit: $( '#ml-downloads-limit' ).val(),
		};
	}

	// Tiles added from JS don't get the server-side controls, so add them here.
	function decorateTile( $tile, state ) {
		$tile.find( '.ml-downloads-controls' ).remove();
		const $controls = $( '<span class="ml-downloads-controls">' ).appendTo( $tile );
		$( '<button type="button" class="ml-downloads-edit">' )
			.append( '<span class="dashicons dashicons-admin-generic" aria-hidden="true"></span>' )
			.append( document.createTextNode( strings.edit ) )
			.attr( 'data-ml-downloads', JSON.stringify( state ) )
			.appendTo( $controls );
	}

	$( document ).on( 'click', '.ml-gallery-add-menu button[data-method="ml-downloads"]', function () {
		open( 0, null );
	} );

	$( document ).on( 'click', '.ml-downloads-edit', function ( e ) {
		e.preventDefault();
		e.stopPropagation();
		let state = null;
		try {
			state = JSON.parse( $( this ).attr( 'data-ml-downloads' ) || 'null' );
		} catch ( err ) {
			state = null;
		}
		open( parseInt( $( this ).closest( '.ml-gallery-item' ).attr( 'data-id' ), 10 ) || 0, state );
	} );

	$( document ).on( 'change', '#ml-downloads-source', showPanel );
	$( document ).on( 'click', '#ml-downloads-close, #ml-downloads-cancel, #ml-downloads-overlay', close );
	$( document ).on( 'keydown', function ( e ) {
		if ( 'Escape' === e.key && $( '#ml-downloads-modal' ).hasClass( 'is-open' ) ) {
			close();
		}
	} );

	$( document ).on( 'click', '#ml-downloads-save', function () {
		if ( request ) {
			return;
		}

		const settings = collect();
		const $status = $( '#ml-downloads-status' );
		const $btn = $( this );

		if ( 'selected' === settings.source && ! settings.downloads.length ) {
			$status.text( strings.pick );
			return;
		}

		$btn.prop( 'disabled', true );
		$status.text( strings.saving );

		const currentId = editId;

		request = $.post( window.ajaxurl, {
			action: 'ml_gallery_downloads_save',
			_wpnonce: strings.nonce,
			id: currentId,
			settings: settings,
		} ).done( function ( res ) {
			if ( ! res || ! res.success || ! res.data ) {
				$status.text( ( res && res.data && res.data.message ) || strings.failed );
				return;
			}

			const data = res.data;
			let $tile = $( '#ml-gallery-preview .ml-gallery-item[data-id="' + data.id + '"]' );

			if ( ! currentId || ! $tile.length ) {
				const position = $( 'input[name="ml_gallery_settings[add_position]"]:checked' ).val() || 'end';
				$( document ).trigger( 'ml-gallery:add-item', [ data, position ] );
				$tile = $( '#ml-gallery-preview .ml-gallery-item[data-id="' + data.id + '"]' );

				// A new tile starts with the default file caption.
				const $input = $tile.find( '.ml-gallery-caption-input' );
				if ( $input.length && ! $input.val() && strings.caption ) {
					$input.val( strings.caption );
					$tile.addClass( 'has-caption' ).find( '.ml-gallery-caption-bar-text' ).text( strings.caption );
				}
			}

			decorateTile( $tile, data.mlDownloads );

			// Same id, new files: the preview re-renders to show them.
			$( document ).trigger( 'ml-gallery:images-changed' );
			close();
		} ).fail( function ( xhr ) {
			const data = xhr && xhr.responseJSON && xhr.responseJSON.data;
			$status.text( ( data && data.message ) || strings.failed );
		} ).always( function () {
			request = null;
			$btn.prop( 'disabled', false );
		} );
	} );

	// ── File details in the caption modal ─────────────────────────────── //

	function captionPicker() {
		let $picker = $( '#ml-downloads-caption-tags' );
		if ( $picker.length || ! strings.tags ) {
			return $picker;
		}
		$picker = $( '<select id="ml-downloads-caption-tags" hidden></select>' ).attr( 'aria-label', strings.insertTag );
		$( '<option value=""></option>' ).text( strings.insertTag ).appendTo( $picker );
		$.each( strings.tags, function ( i, t ) {
			$( '<option></option>' ).val( t.tag ).text( t.label ).appendTo( $picker );
		} );
		$picker.insertBefore( '#ml-caption-editor-wrap' );
		return $picker;
	}

	// The caption modal is shared by every tile: the picker shows only for a Downloads tile.
	let captionIsDownloads = false;

	$( document ).on( 'ml-gallery:caption-item', function ( event, id, $item ) {
		captionIsDownloads = !! ( $item && $item.find( '.ml-downloads-edit' ).length );
		captionPicker().prop( 'hidden', ! captionIsDownloads ).val( '' );
		// The template is the manual caption; the stand-in attachment has no media caption.
		$( '#ml-caption-tabs' ).toggleClass( 'ml-downloads-manual-only', captionIsDownloads );
	} );

	// The modal opens on the gallery's caption source once fields load; move to Manual after.
	$( document ).on( 'ajaxSuccess', function ( event, xhr, options ) {
		if ( ! captionIsDownloads || String( ( options && options.data ) || '' ).indexOf( 'action=ml_get_caption_fields' ) === -1 ) {
			return;
		}
		const $manual = $( '.ml-caption-tab[data-source="manual"]' );
		if ( $manual.length && ! $manual.hasClass( 'is-active' ) ) {
			$manual.trigger( 'click' );
		}
	} );

	// Insert at the cursor, in TinyMCE or in the Text tab's textarea.
	$( document ).on( 'change', '#ml-downloads-caption-tags', function () {
		const tag = String( $( this ).val() || '' );
		$( this ).val( '' );
		if ( ! tag ) {
			return;
		}

		const ed = typeof window.tinymce !== 'undefined' ? window.tinymce.get( CAPTION_EDITOR_ID ) : null;
		if ( ed && ! ed.isHidden() ) {
			ed.focus();
			ed.insertContent( tag );
			return;
		}

		const area = document.getElementById( CAPTION_EDITOR_ID );
		if ( ! area ) {
			return;
		}
		const start = typeof area.selectionStart === 'number' ? area.selectionStart : area.value.length;
		const end = typeof area.selectionEnd === 'number' ? area.selectionEnd : start;
		area.value = area.value.slice( 0, start ) + tag + area.value.slice( end );
		area.focus();
		area.selectionStart = area.selectionEnd = start + tag.length;
		$( area ).trigger( 'input' );
	} );
}( jQuery ) );
