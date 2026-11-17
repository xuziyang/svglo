use serde::Deserialize;
use vtracer::{
    progress::{CancelToken, Phase, Progress},
    svg::SvgWriter,
    ColorImage, Config, Session, VectorDoc,
};
use wasm_bindgen::prelude::*;

/// Browser-side conversion options (camelCase from JS). Omitted fields fall
/// back to `vtracer::Config::default()`.
#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Options {
    clustering: Option<String>,
    hierarchical: Option<String>,
    mode: Option<String>,
    filter_speckle: Option<usize>,
    color_precision: Option<i32>,
    layer_difference: Option<i32>,
    watershed_detail: Option<u32>,
    binary_threshold: Option<u8>,
    adaptive: Option<bool>,
    adaptive_window: Option<u32>,
    adaptive_t: Option<f64>,
    max_colors: Option<usize>,
    corner_threshold: Option<i32>,
    length_threshold: Option<f64>,
    max_iterations: Option<usize>,
    splice_threshold: Option<i32>,
    simplify: Option<f64>,
    optimize: Option<u8>,
    path_precision: Option<u32>,
    /// Original (untraced) image size, used for the root `<svg>` dimensions
    /// when the traced input was downscaled.
    source_width: Option<u32>,
    source_height: Option<u32>,
}

fn err(msg: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&msg.to_string())
}

fn config_from(options: JsValue) -> Result<(Config, Option<(u32, u32)>), JsValue> {
    let opts: Options = if options.is_undefined() || options.is_null() {
        Options::default()
    } else {
        serde_wasm_bindgen::from_value(options).map_err(err)?
    };

    let mut config = Config::default();

    if let Some(v) = opts.clustering {
        config.clustering = v.parse().map_err(err)?;
    }
    if let Some(v) = opts.hierarchical {
        config.hierarchical = v.parse().map_err(err)?;
    }
    if let Some(v) = opts.mode {
        config.mode = v.parse().map_err(err)?;
    }
    if let Some(v) = opts.filter_speckle {
        config.filter_speckle = v;
    }
    if let Some(v) = opts.color_precision {
        config.color_precision = v;
    }
    if let Some(v) = opts.layer_difference {
        config.layer_difference = v;
    }
    if let Some(v) = opts.watershed_detail {
        config.watershed_detail = v;
    }
    if let Some(v) = opts.binary_threshold {
        config.binary_threshold = v;
    }
    if let Some(v) = opts.adaptive {
        config.binary_adaptive = v;
    }
    if let Some(v) = opts.adaptive_window {
        config.binary_adaptive_window = v;
    }
    if let Some(v) = opts.adaptive_t {
        config.binary_adaptive_t = v;
    }
    if let Some(v) = opts.max_colors.filter(|&v| v > 0) {
        config.max_colors = Some(v);
    }
    if let Some(v) = opts.corner_threshold {
        config.corner_threshold = v;
    }
    if let Some(v) = opts.length_threshold {
        config.length_threshold = v;
    }
    if let Some(v) = opts.max_iterations {
        config.max_iterations = v;
    }
    if let Some(v) = opts.splice_threshold {
        config.splice_threshold = v;
    }
    if let Some(v) = opts.simplify.filter(|&v| v > 0.0) {
        config.simplify = Some(v);
    }
    if let Some(v) = opts.optimize {
        config.optimize = v;
    }
    if let Some(v) = opts.path_precision {
        config.path_precision = Some(v);
    }

    let source_size = match (opts.source_width, opts.source_height) {
        (Some(w), Some(h)) if w > 0 && h > 0 => Some((w, h)),
        _ => None,
    };

    Ok((config, source_size))
}

/// Serialize the traced document. `source_size` is the original image size and
/// is used for the root `<svg>` width/height when the traced input was
/// downscaled; the `viewBox` always stays in traced pixels.
fn serialize_svg(doc: &VectorDoc, config: &Config, source_size: Option<(u32, u32)>) -> String {
    let writer = SvgWriter {
        relative: config.optimize >= 1,
        shorthands: config.optimize >= 2,
        precision: config.path_precision,
    };
    let raw = writer.write(doc);

    // Strip upstream Generator comment and add viewBox for responsive SVG scaling.
    let target_open = format!(
        "<svg version=\"1.1\" xmlns=\"http://www.w3.org/2000/svg\" width=\"{}\" height=\"{}\">",
        doc.width, doc.height
    );
    if let Some(idx) = raw.find(&target_open) {
        let (out_width, out_height) = source_size.unwrap_or((doc.width, doc.height));
        let mut out = String::with_capacity(raw.len() + 32);
        out.push_str("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
        out.push_str(&format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {} {}\" width=\"{}\" height=\"{}\">",
            doc.width, doc.height, out_width, out_height
        ));
        out.push_str(&raw[idx + target_open.len()..]);
        out
    } else {
        raw
    }
}

/// Stateful vectorization session for one image. Caches segmentation and
/// watershed hierarchy across parameter changes.
#[wasm_bindgen]
pub struct VTracerSession {
    session: Session,
}

#[wasm_bindgen]
impl VTracerSession {
    #[wasm_bindgen(constructor)]
    pub fn new(rgba: Vec<u8>, width: usize, height: usize) -> Result<VTracerSession, JsValue> {
        if rgba.len() != width * height * 4 {
            return Err(err(format!(
                "rgba length {} != width*height*4 ({})",
                rgba.len(),
                width * height * 4
            )));
        }
        Ok(Self {
            session: Session::new(ColorImage {
                pixels: rgba,
                width,
                height,
            }),
        })
    }

    pub fn render(
        &mut self,
        options: JsValue,
        on_progress: Option<js_sys::Function>,
    ) -> Result<String, JsValue> {
        let (config, source_size) = config_from(options)?;
        let cancel = CancelToken::new();
        let mut last_pct: i32 = -1;
        let mut cb = |p: Progress| {
            let Some(ref f) = on_progress else { return };
            let pct = match p.phase {
                Phase::Segment => (p.fraction * 50.0).round() as i32,
                Phase::Compose => (50.0 + p.fraction * 45.0).round() as i32,
                Phase::Optimize => (95.0 + p.fraction * 5.0).round() as i32,
            }
            .clamp(0, 100);
            if pct != last_pct {
                last_pct = pct;
                let _ = f.call1(&JsValue::NULL, &JsValue::from(pct));
            }
        };
        let doc = self
            .session
            .render_with_progress(&config, &cancel, &mut cb)
            .map_err(err)?;
        Ok(serialize_svg(&doc, &config, source_size))
    }
}
