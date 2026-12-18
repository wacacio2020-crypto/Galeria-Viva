//! Converte formatos que o navegador (WebView2) não abre sozinho para PNG:
//! TIFF, TGA, PNM, QOI, HDR, DDS, PSD e fotos RAW (usa a prévia JPEG embutida).

use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::{DynamicImage, ExtendedColorType, ImageEncoder, ImageFormat};
use std::io::Cursor;
use std::path::Path;

pub const EXT_RAW: &[&str] = &[
    "cr2", "cr3", "crw", "nef", "nrw", "arw", "srf", "sr2", "dng", "orf", "rw2", "raf", "pef",
    "srw", "3fr", "erf", "kdc", "mrw", "rwl", "raw",
];
pub const EXT_CONVERTIDAS: &[&str] = &[
    "tif", "tiff", "tga", "pbm", "pgm", "ppm", "pnm", "pam", "qoi", "hdr", "dds", "psd",
];

pub fn extensao(caminho: &str) -> String {
    Path::new(caminho)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default()
}

fn orientacao_exif(dados: &[u8]) -> u32 {
    exif::Reader::new()
        .read_from_container(&mut Cursor::new(dados))
        .ok()
        .and_then(|e| {
            e.get_field(exif::Tag::Orientation, exif::In::PRIMARY)
                .and_then(|f| f.value.get_uint(0))
        })
        .unwrap_or(1)
}

fn aplicar_orientacao(img: DynamicImage, o: u32) -> DynamicImage {
    match o {
        2 => img.fliph(),
        3 => img.rotate180(),
        4 => img.flipv(),
        5 => img.rotate90().fliph(),
        6 => img.rotate90(),
        7 => img.rotate270().fliph(),
        8 => img.rotate270(),
        _ => img,
    }
}

/// Fim de um JPEG que começa em `ini` (percorre os segmentos até o EOI).
fn fim_do_jpeg(d: &[u8], ini: usize) -> Option<usize> {
    let mut p = ini + 2;
    loop {
        if p + 4 > d.len() || d[p] != 0xFF {
            return None;
        }
        let m = d[p + 1];
        if m == 0xFF {
            p += 1;
            continue;
        }
        if m == 0xD9 {
            return Some(p + 2);
        }
        if m == 0x01 || (0xD0..=0xD8).contains(&m) {
            p += 2;
            continue;
        }
        let len = ((d[p + 2] as usize) << 8) | d[p + 3] as usize;
        if len < 2 || p + 2 + len > d.len() {
            return None;
        }
        let fim_seg = p + 2 + len;
        if m == 0xDA {
            // dados comprimidos: segue até o próximo marcador de verdade
            let mut q = fim_seg;
            loop {
                if q + 1 >= d.len() {
                    return None;
                }
                if d[q] == 0xFF {
                    let n = d[q + 1];
                    if n == 0x00 || (0xD0..=0xD7).contains(&n) {
                        q += 2;
                        continue;
                    }
                    if n == 0xFF {
                        q += 1;
                        continue;
                    }
                    break;
                }
                q += 1;
            }
            p = q;
        } else {
            p = fim_seg;
        }
    }
}

/// Procura dentro do arquivo RAW o maior JPEG embutido (a prévia).
fn extrair_preview_jpeg(dados: &[u8]) -> Option<Vec<u8>> {
    let mut melhor: Option<(usize, usize)> = None;
    let mut i = 0;
    while i + 3 < dados.len() {
        if dados[i] == 0xFF && dados[i + 1] == 0xD8 && dados[i + 2] == 0xFF {
            if let Some(fim) = fim_do_jpeg(dados, i) {
                let maior = match melhor {
                    Some((a, b)) => fim - i > b - a,
                    None => true,
                };
                if maior {
                    melhor = Some((i, fim));
                }
                i = fim;
                continue;
            }
        }
        i += 1;
    }
    melhor.map(|(a, b)| dados[a..b].to_vec())
}

fn decodificar_raw(dados: &[u8]) -> Result<DynamicImage, String> {
    let jpeg = extrair_preview_jpeg(dados)
        .ok_or("Não encontrei a prévia JPEG dentro deste arquivo RAW")?;
    let img = image::load_from_memory_with_format(&jpeg, ImageFormat::Jpeg)
        .map_err(|e| format!("Prévia do RAW inválida: {e}"))?;
    Ok(aplicar_orientacao(img, orientacao_exif(dados)))
}

fn decodificar_psd(dados: &[u8]) -> Result<DynamicImage, String> {
    let psd = psd::Psd::from_bytes(dados).map_err(|e| format!("PSD inválido: {e:?}"))?;
    let (w, h) = (psd.width(), psd.height());
    let buf = image::RgbaImage::from_raw(w, h, psd.rgba()).ok_or("PSD com tamanho inesperado")?;
    Ok(DynamicImage::ImageRgba8(buf))
}

fn decodificar(ext: &str, dados: &[u8]) -> Result<DynamicImage, String> {
    let com = |f: ImageFormat| {
        image::load_from_memory_with_format(dados, f).map_err(|e| format!("Não consegui abrir: {e}"))
    };
    if EXT_RAW.contains(&ext) {
        return decodificar_raw(dados);
    }
    match ext {
        "psd" => decodificar_psd(dados),
        "tif" | "tiff" => Ok(aplicar_orientacao(com(ImageFormat::Tiff)?, orientacao_exif(dados))),
        "tga" => com(ImageFormat::Tga),
        "pbm" | "pgm" | "ppm" | "pnm" | "pam" => com(ImageFormat::Pnm),
        "qoi" => com(ImageFormat::Qoi),
        "hdr" => com(ImageFormat::Hdr),
        "dds" => com(ImageFormat::Dds),
        _ => Err(format!("Formato .{ext} não suportado")),
    }
}

fn codificar_png(img: &DynamicImage) -> Result<Vec<u8>, String> {
    let rgba = img.to_rgba8();
    let (w, h) = rgba.dimensions();
    let mut saida = Vec::with_capacity((w as usize) * (h as usize) / 2);
    PngEncoder::new_with_quality(&mut saida, CompressionType::Fast, FilterType::NoFilter)
        .write_image(rgba.as_raw(), w, h, ExtendedColorType::Rgba8)
        .map_err(|e| e.to_string())?;
    Ok(saida)
}

/// Abre o arquivo, (opcionalmente reduz) e devolve PNG.
pub fn converter_para_png(caminho: &str, max_lado: Option<u32>) -> Result<Vec<u8>, String> {
    let ext = extensao(caminho);
    let dados = std::fs::read(caminho).map_err(|e| e.to_string())?;
    let img = decodificar(&ext, &dados)?;
    let img = match max_lado {
        Some(m) if img.width().max(img.height()) > m => img.thumbnail(m, m),
        _ => img,
    };
    codificar_png(&img)
}

#[cfg(test)]
mod testes {
    use super::*;

    fn imagem_teste(w: u32, h: u32) -> DynamicImage {
        let mut im = image::RgbImage::new(w, h);
        for (x, y, p) in im.enumerate_pixels_mut() {
            *p = image::Rgb([(x * 4 % 256) as u8, (y * 5 % 256) as u8, 120]);
        }
        DynamicImage::ImageRgb8(im)
    }

    fn codificar(img: &DynamicImage, f: ImageFormat) -> Vec<u8> {
        let mut c = Cursor::new(Vec::new());
        img.write_to(&mut c, f).unwrap();
        c.into_inner()
    }

    #[test]
    fn formatos_simples() {
        let img = imagem_teste(64, 48);
        for (ext, f) in [
            ("tif", ImageFormat::Tiff),
            ("tga", ImageFormat::Tga),
            ("ppm", ImageFormat::Pnm),
            ("qoi", ImageFormat::Qoi),
        ] {
            let dados = codificar(&img, f);
            let r = decodificar(ext, &dados).unwrap_or_else(|e| panic!("{ext}: {e}"));
            assert_eq!((r.width(), r.height()), (64, 48), "{ext}");
        }
    }

    #[test]
    fn raw_pega_a_maior_previa_mesmo_com_miniatura_dentro() {
        let miniatura = codificar(&imagem_teste(16, 12), ImageFormat::Jpeg);
        let principal = codificar(&imagem_teste(200, 150), ImageFormat::Jpeg);
        let mut arquivo = vec![0x49, 0x49, 0x2A, 0x00, 1, 2, 3, 4, 5];
        arquivo.extend_from_slice(&miniatura);
        arquivo.extend_from_slice(&[9, 9, 9, 9, 0xFF, 0x00, 7]);
        arquivo.extend_from_slice(&principal);
        arquivo.extend_from_slice(&[1, 2, 3]);
        let img = decodificar("cr2", &arquivo).unwrap();
        assert_eq!((img.width(), img.height()), (200, 150));
    }

    #[test]
    fn png_e_reducao() {
        let dados = codificar(&imagem_teste(400, 200), ImageFormat::Tiff);
        let tmp = std::env::temp_dir().join("vp_teste.tif");
        std::fs::write(&tmp, dados).unwrap();
        let png = converter_para_png(tmp.to_str().unwrap(), Some(100)).unwrap();
        let img = image::load_from_memory_with_format(&png, ImageFormat::Png).unwrap();
        assert_eq!((img.width(), img.height()), (100, 50));
    }

    #[test]
    fn extensao_desconhecida() {
        assert!(decodificar("xyz", &[0u8; 4]).is_err());
    }
}
