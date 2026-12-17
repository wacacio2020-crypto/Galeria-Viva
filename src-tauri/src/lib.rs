use serde::Serialize;
use std::path::{Path, PathBuf};

const EXTENSOES: &[&str] = &["jpg", "jpeg", "jfif", "png", "bmp", "gif", "webp", "ico", "svg"];

#[derive(Serialize)]
struct Listagem {
    arquivos: Vec<String>,
    indice: usize,
}

#[derive(PartialEq, Eq, PartialOrd, Ord)]
enum Pedaco {
    Num(u128),
    Txt(String),
}

/// Ordenação "natural": foto2 vem antes de foto10.
fn chave_natural(nome: &str) -> Vec<Pedaco> {
    let mut saida = Vec::new();
    let mut num = String::new();
    let mut txt = String::new();
    for c in nome.to_lowercase().chars() {
        if c.is_ascii_digit() {
            if !txt.is_empty() {
                saida.push(Pedaco::Txt(std::mem::take(&mut txt)));
            }
            num.push(c);
        } else {
            if !num.is_empty() {
                saida.push(Pedaco::Num(num.parse().unwrap_or(0)));
                num.clear();
            }
            txt.push(c);
        }
    }
    if !num.is_empty() {
        saida.push(Pedaco::Num(num.parse().unwrap_or(0)));
    }
    if !txt.is_empty() {
        saida.push(Pedaco::Txt(txt));
    }
    saida
}

fn eh_imagem(p: &Path) -> bool {
    p.extension()
        .and_then(|e| e.to_str())
        .map(|e| EXTENSOES.contains(&e.to_lowercase().as_str()))
        .unwrap_or(false)
}

/// Recebe um arquivo ou uma pasta e devolve todas as imagens da pasta, em ordem natural.
#[tauri::command]
fn listar_imagens(caminho: String) -> Result<Listagem, String> {
    let p = PathBuf::from(&caminho);
    let (pasta, alvo) = if p.is_dir() {
        (p.clone(), None)
    } else if p.is_file() {
        let pai = p.parent().map(|x| x.to_path_buf()).ok_or("Pasta inválida")?;
        (pai, Some(p.clone()))
    } else {
        return Err("Caminho não encontrado".into());
    };

    let mut arquivos: Vec<PathBuf> = std::fs::read_dir(&pasta)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.is_file() && eh_imagem(p))
        .collect();
    arquivos.sort_by_key(|p| chave_natural(&p.file_name().unwrap_or_default().to_string_lossy()));

    let indice = alvo
        .and_then(|a| arquivos.iter().position(|x| x == &a))
        .unwrap_or(0);

    Ok(Listagem {
        arquivos: arquivos.iter().map(|p| p.to_string_lossy().into_owned()).collect(),
        indice,
    })
}

/// Caminho passado na linha de comando ("Abrir com..." do Windows).
#[tauri::command]
fn caminho_inicial() -> Option<String> {
    std::env::args().nth(1)
}

#[tauri::command]
fn tamanho_arquivo(caminho: String) -> u64 {
    std::fs::metadata(caminho).map(|m| m.len()).unwrap_or(0)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            listar_imagens,
            caminho_inicial,
            tamanho_arquivo
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Visualizador Pro");
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn ordem_natural() {
        let mut v = vec!["foto10.jpg", "foto2.jpg", "Foto1.jpg", "a.png"];
        v.sort_by_key(|s| chave_natural(s));
        assert_eq!(v, vec!["a.png", "Foto1.jpg", "foto2.jpg", "foto10.jpg"]);
    }

    #[test]
    fn extensoes() {
        assert!(eh_imagem(Path::new("x.JPG")));
        assert!(!eh_imagem(Path::new("x.txt")));
    }
}
