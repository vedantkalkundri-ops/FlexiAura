use flate2::read::{DeflateDecoder, ZlibDecoder};
use std::io::Read;

const MAX_DECOMPRESSED_SIZE: u64 = 5 * 1024 * 1024;

fn read_u16_le(bytes: &[u8], offset: usize) -> Option<u16> {
    let slice = bytes.get(offset..offset + 2)?;
    Some(u16::from_le_bytes([slice[0], slice[1]]))
}

fn read_u32_le(bytes: &[u8], offset: usize) -> Option<u32> {
    let slice = bytes.get(offset..offset + 4)?;
    Some(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn read_zip_entry(zip_bytes: &[u8], target_name: &str) -> Result<Vec<u8>, String> {
    // Locate End of Central Directory record scanning backward from the end.
    let min_eocd_len = 22usize;
    if zip_bytes.len() < min_eocd_len {
        return Err("Invalid ZIP/DOCX archive.".to_string());
    }
    let search_start = zip_bytes.len().saturating_sub(65_557);
    let mut eocd_pos = None;
    for pos in (search_start..=zip_bytes.len() - min_eocd_len).rev() {
        if read_u32_le(zip_bytes, pos) == Some(0x0605_4B50) {
            eocd_pos = Some(pos);
            break;
        }
    }

    let eocd_pos = eocd_pos.ok_or_else(|| "Invalid ZIP/DOCX archive (missing directory).".to_string())?;
    let entry_count = read_u16_le(zip_bytes, eocd_pos + 10)
        .ok_or_else(|| "Invalid ZIP/DOCX archive.".to_string())? as usize;
    let cd_offset = read_u32_le(zip_bytes, eocd_pos + 16)
        .ok_or_else(|| "Invalid ZIP/DOCX archive.".to_string())? as usize;

    let wanted = target_name.replace('\\', "/").to_ascii_lowercase();
    let mut cursor = cd_offset;

    for _ in 0..entry_count {
        if read_u32_le(zip_bytes, cursor) != Some(0x0201_4B50) {
            break;
        }
        let method = read_u16_le(zip_bytes, cursor + 10).ok_or("Invalid ZIP entry.")?;
        let compressed_size = read_u32_le(zip_bytes, cursor + 20).ok_or("Invalid ZIP entry.")? as usize;
        let name_len = read_u16_le(zip_bytes, cursor + 28).ok_or("Invalid ZIP entry.")? as usize;
        let extra_len = read_u16_le(zip_bytes, cursor + 30).ok_or("Invalid ZIP entry.")? as usize;
        let comment_len = read_u16_le(zip_bytes, cursor + 32).ok_or("Invalid ZIP entry.")? as usize;
        let local_header_offset = read_u32_le(zip_bytes, cursor + 42).ok_or("Invalid ZIP entry.")? as usize;

        let name_slice = zip_bytes
            .get(cursor + 46..cursor + 46 + name_len)
            .ok_or("Invalid ZIP entry name.")?;
        let entry_name = String::from_utf8_lossy(name_slice)
            .replace('\\', "/")
            .to_ascii_lowercase();

        cursor = cursor + 46 + name_len + extra_len + comment_len;

        if entry_name != wanted {
            continue;
        }

        if read_u32_le(zip_bytes, local_header_offset) != Some(0x0403_4B50) {
            return Err("Corrupt ZIP/DOCX entry header.".to_string());
        }
        let local_name_len = read_u16_le(zip_bytes, local_header_offset + 26)
            .ok_or("Invalid local ZIP header.")? as usize;
        let local_extra_len = read_u16_le(zip_bytes, local_header_offset + 28)
            .ok_or("Invalid local ZIP header.")? as usize;
        let data_start = local_header_offset + 30 + local_name_len + local_extra_len;
        let data_end = data_start
            .checked_add(compressed_size)
            .ok_or("ZIP entry size overflow.")?;
        let raw_data = zip_bytes
            .get(data_start..data_end)
            .ok_or("Truncated ZIP/DOCX entry data.")?;

        return match method {
            0 => {
                if raw_data.len() as u64 > MAX_DECOMPRESSED_SIZE {
                    return Err("Document content is too large to read.".to_string());
                }
                Ok(raw_data.to_vec())
            }
            8 => {
                let decoder = DeflateDecoder::new(raw_data);
                let mut limited = decoder.take(MAX_DECOMPRESSED_SIZE + 1);
                let mut out = Vec::new();
                limited
                    .read_to_end(&mut out)
                    .map_err(|error| format!("Could not decompress document: {error}"))?;
                if out.len() as u64 > MAX_DECOMPRESSED_SIZE {
                    return Err("Document content is too large to read.".to_string());
                }
                Ok(out)
            }
            other => Err(format!("Unsupported DOCX compression method ({other}).")),
        };
    }

    Err(format!("Entry '{target_name}' was not found in the document."))
}

fn decode_xml_entities(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch != '&' {
            out.push(ch);
            continue;
        }
        let mut entity = String::new();
        let mut terminated = false;
        while let Some(&next) = chars.peek() {
            chars.next();
            if next == ';' {
                terminated = true;
                break;
            }
            entity.push(next);
            if entity.len() > 10 {
                break;
            }
        }
        if !terminated {
            out.push('&');
            out.push_str(&entity);
            continue;
        }
        match entity.as_str() {
            "amp" => out.push('&'),
            "lt" => out.push('<'),
            "gt" => out.push('>'),
            "quot" => out.push('"'),
            "apos" => out.push('\''),
            s if s.starts_with("#x") || s.starts_with("#X") => {
                if let Ok(code) = u32::from_str_radix(&s[2..], 16) {
                    if let Some(c) = char::from_u32(code) {
                        out.push(c);
                        continue;
                    }
                }
                out.push('&');
                out.push_str(s);
                out.push(';');
            }
            s if s.starts_with('#') => {
                if let Ok(code) = s[1..].parse::<u32>() {
                    if let Some(c) = char::from_u32(code) {
                        out.push(c);
                        continue;
                    }
                }
                out.push('&');
                out.push_str(s);
                out.push(';');
            }
            other => {
                out.push('&');
                out.push_str(other);
                out.push(';');
            }
        }
    }
    out
}

pub fn extract_docx_text(bytes: &[u8]) -> Result<String, String> {
    let xml_bytes = read_zip_entry(bytes, "word/document.xml")?;
    let xml = String::from_utf8_lossy(&xml_bytes);

    let mut out = String::new();
    let mut in_text = false;
    let mut text_buf = String::new();
    let mut cursor = 0;

    while cursor < xml.len() {
        let rest = &xml[cursor..];
        let Some(lt_rel) = rest.find('<') else {
            if in_text {
                text_buf.push_str(rest);
            }
            break;
        };

        if in_text && lt_rel > 0 {
            text_buf.push_str(&rest[..lt_rel]);
        }

        let tag_start = cursor + lt_rel;
        let Some(gt_rel) = xml[tag_start..].find('>') else {
            break;
        };
        let tag_end = tag_start + gt_rel;
        let tag = xml[tag_start + 1..tag_end].trim();
        cursor = tag_end + 1;

        if tag.starts_with("w:t ") || tag == "w:t" {
            in_text = true;
            text_buf.clear();
        } else if tag == "/w:t" {
            if in_text {
                out.push_str(&decode_xml_entities(&text_buf));
                text_buf.clear();
                in_text = false;
            }
        } else if tag == "/w:p" || tag == "w:br" || tag == "w:br/" || tag.starts_with("w:br ") || tag == "w:cr" || tag == "w:cr/" || tag == "/w:tr" {
            out.push('\n');
        } else if tag == "w:tab" || tag == "w:tab/" || tag == "/w:tc" {
            out.push('\t');
        } else if tag == "w:p/" || tag.starts_with("w:p ") && tag.ends_with('/') {
            out.push('\n');
        }
    }

    Ok(clean_extracted_text(&out))
}

pub fn extract_rtf_text(bytes: &[u8]) -> Result<String, String> {
    let input = String::from_utf8_lossy(bytes);
    if !input.trim_start().starts_with("{\\rtf") {
        return Err("File is not a valid RTF document.".to_string());
    }

    let chars: Vec<char> = input.chars().collect();
    let mut i = 0;
    let mut out = String::new();
    let mut skip_depth: usize = 0;
    let mut brace_depth: usize = 0;

    while i < chars.len() {
        let ch = chars[i];
        match ch {
            '{' => {
                brace_depth += 1;
                if skip_depth == 0 {
                    let lookahead: String = chars[i + 1..chars.len().min(i + 20)].iter().collect();
                    if lookahead.starts_with("\\*")
                        || lookahead.starts_with("\\fonttbl")
                        || lookahead.starts_with("\\colortbl")
                        || lookahead.starts_with("\\stylesheet")
                        || lookahead.starts_with("\\info")
                        || lookahead.starts_with("\\pict")
                    {
                        skip_depth = brace_depth;
                    }
                }
                i += 1;
            }
            '}' => {
                if skip_depth > 0 && brace_depth == skip_depth {
                    skip_depth = 0;
                }
                brace_depth = brace_depth.saturating_sub(1);
                i += 1;
            }
            '\\' => {
                i += 1;
                if i >= chars.len() {
                    break;
                }
                let next = chars[i];
                if next == '\\' || next == '{' || next == '}' {
                    if skip_depth == 0 {
                        out.push(next);
                    }
                    i += 1;
                } else if next == '\'' && i + 2 < chars.len() {
                    let hex: String = chars[i + 1..i + 3].iter().collect();
                    if skip_depth == 0 {
                        if let Ok(byte) = u8::from_str_radix(&hex, 16) {
                            out.push(byte as char);
                        }
                    }
                    i += 3;
                } else if next.is_ascii_alphabetic() {
                    let start = i;
                    while i < chars.len() && chars[i].is_ascii_alphabetic() {
                        i += 1;
                    }
                    let word: String = chars[start..i].iter().collect();
                    let num_start = i;
                    if i < chars.len() && (chars[i] == '-' || chars[i].is_ascii_digit()) {
                        i += 1;
                        while i < chars.len() && chars[i].is_ascii_digit() {
                            i += 1;
                        }
                    }
                    let num_str: String = chars[num_start..i].iter().collect();
                    if i < chars.len() && chars[i] == ' ' {
                        i += 1;
                    }
                    if skip_depth == 0 {
                        match word.as_str() {
                            "par" | "line" => out.push('\n'),
                            "tab" => out.push('\t'),
                            "u" => {
                                if let Ok(code) = num_str.parse::<i32>() {
                                    let adjusted = if code < 0 { (code + 65536) as u32 } else { code as u32 };
                                    if let Some(c) = char::from_u32(adjusted) {
                                        out.push(c);
                                    }
                                }
                                if i < chars.len() && chars[i] == '?' {
                                    i += 1;
                                }
                            }
                            _ => {}
                        }
                    }
                } else {
                    i += 1;
                }
            }
            '\r' | '\n' => i += 1,
            other => {
                if skip_depth == 0 {
                    out.push(other);
                }
                i += 1;
            }
        }
    }

    Ok(clean_extracted_text(&out))
}

fn unescape_pdf_string(input: &[u8]) -> String {
    let mut out = String::new();
    let mut i = 0;
    while i < input.len() {
        let b = input[i];
        if b == b'\\' && i + 1 < input.len() {
            i += 1;
            match input[i] {
                b'n' => out.push('\n'),
                b'r' => out.push('\r'),
                b't' => out.push('\t'),
                b'b' => out.push('\u{0008}'),
                b'f' => out.push('\u{000C}'),
                b'(' => out.push('('),
                b')' => out.push(')'),
                b'\\' => out.push('\\'),
                d if (b'0'..=b'7').contains(&d) => {
                    let mut val = (d - b'0') as u32;
                    let mut count = 1;
                    while count < 3 && i + 1 < input.len() && (b'0'..=b'7').contains(&input[i + 1]) {
                        i += 1;
                        val = val * 8 + (input[i] - b'0') as u32;
                        count += 1;
                    }
                    if let Some(c) = char::from_u32(val) {
                        out.push(c);
                    }
                }
                other => out.push(other as char),
            }
        } else {
            out.push(b as char);
        }
        i += 1;
    }
    out
}

fn extract_text_from_pdf_stream(stream: &[u8], out: &mut String) {
    let text = String::from_utf8_lossy(stream);
    if !text.contains("BT") {
        return;
    }

    let bytes = stream;
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'(' {
            i += 1;
            let start = i;
            let mut depth = 1usize;
            while i < bytes.len() && depth > 0 {
                if bytes[i] == b'\\' {
                    i += 2;
                    continue;
                }
                if bytes[i] == b'(' {
                    depth += 1;
                } else if bytes[i] == b')' {
                    depth -= 1;
                    if depth == 0 {
                        break;
                    }
                }
                i += 1;
            }
            let slice = &bytes[start..i.min(bytes.len())];
            let chunk = unescape_pdf_string(slice);
            out.push_str(&chunk);
            if i < bytes.len() {
                i += 1;
            }
            // Peek ahead for operator newline hints.
            let tail_end = (i + 12).min(bytes.len());
            let tail = String::from_utf8_lossy(&bytes[i..tail_end]);
            let trimmed = tail.trim_start();
            if trimmed.starts_with("Tj") || trimmed.starts_with("'") || trimmed.starts_with("\"") {
                out.push('\n');
            }
            continue;
        }
        if bytes[i] == b'T' && i + 1 < bytes.len() && bytes[i + 1] == b'*' {
            out.push('\n');
            i += 2;
            continue;
        }
        if bytes[i] == b']' {
            let tail_end = (i + 8).min(bytes.len());
            let tail = String::from_utf8_lossy(&bytes[i + 1..tail_end]);
            if tail.trim_start().starts_with("TJ") {
                out.push('\n');
            }
        }
        i += 1;
    }
}

pub fn extract_pdf_text(bytes: &[u8]) -> Result<String, String> {
    if !bytes.starts_with(b"%PDF") {
        return Err("File is not a valid PDF document.".to_string());
    }

    let mut extracted = String::new();
    let stream_marker = b"stream";
    let endstream_marker = b"endstream";
    let mut pos = 0;

    while let Some(rel) = bytes[pos..]
        .windows(stream_marker.len())
        .position(|w| w == stream_marker)
    {
        let marker_pos = pos + rel;
        let dict_start = marker_pos.saturating_sub(256);
        let dict_text = String::from_utf8_lossy(&bytes[dict_start..marker_pos]);
        let is_flate = dict_text.contains("/FlateDecode");

        let mut data_start = marker_pos + stream_marker.len();
        if data_start < bytes.len() && bytes[data_start] == b'\r' {
            data_start += 1;
        }
        if data_start < bytes.len() && bytes[data_start] == b'\n' {
            data_start += 1;
        }

        let Some(end_rel) = bytes[data_start..]
            .windows(endstream_marker.len())
            .position(|w| w == endstream_marker)
        else {
            break;
        };
        let mut data_end = data_start + end_rel;
        while data_end > data_start && (bytes[data_end - 1] == b'\n' || bytes[data_end - 1] == b'\r') {
            data_end -= 1;
        }

        let raw_stream = &bytes[data_start..data_end];
        if is_flate {
            let mut decoder = ZlibDecoder::new(raw_stream).take(MAX_DECOMPRESSED_SIZE);
            let mut decoded = Vec::new();
            if decoder.read_to_end(&mut decoded).is_ok() {
                extract_text_from_pdf_stream(&decoded, &mut extracted);
            }
        } else {
            extract_text_from_pdf_stream(raw_stream, &mut extracted);
        }

        pos = data_start + end_rel + endstream_marker.len();
    }

    let cleaned = clean_extracted_text(&extracted);
    if cleaned.is_empty() {
        return Err("This PDF does not contain extractable text (it may be scanned or image-based).".to_string());
    }
    Ok(cleaned)
}

fn clean_extracted_text(raw: &str) -> String {
    let normalized = raw.replace("\r\n", "\n").replace('\r', "\n");
    let mut lines: Vec<&str> = Vec::new();
    let mut consecutive_blank = 0;
    for line in normalized.lines() {
        let trimmed = line.trim_end();
        if trimmed.is_empty() {
            consecutive_blank += 1;
            if consecutive_blank <= 1 {
                lines.push("");
            }
        } else {
            consecutive_blank = 0;
            lines.push(trimmed);
        }
    }
    lines.join("\n").trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::document_builder;
    use flate2::write::DeflateEncoder;
    use flate2::Compression;
    use std::io::Write;

    #[test]
    fn extracts_text_from_stored_docx() {
        let docx = document_builder::build_docx("TLS Report\nHello <World> & friends");
        let text = extract_docx_text(&docx).unwrap();
        assert_eq!(text, "TLS Report\nHello <World> & friends");
    }

    #[test]
    fn extracts_text_from_deflated_docx() {
        let xml = r#"<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>Deflated TLS Report</w:t></w:r></w:p><w:p><w:r><w:t>Line 2 &amp; more</w:t></w:r></w:p></w:body></w:document>"#;
        let mut encoder = DeflateEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(xml.as_bytes()).unwrap();
        let compressed = encoder.finish().unwrap();

        let mut zip = Vec::new();
        let name = b"word/document.xml";
        // Local header
        zip.extend_from_slice(&0x0403_4B50u32.to_le_bytes());
        zip.extend_from_slice(&20u16.to_le_bytes());
        zip.extend_from_slice(&0u16.to_le_bytes());
        zip.extend_from_slice(&8u16.to_le_bytes()); // deflate
        zip.extend_from_slice(&0u16.to_le_bytes());
        zip.extend_from_slice(&0u16.to_le_bytes());
        zip.extend_from_slice(&0u32.to_le_bytes()); // crc ignored by reader
        zip.extend_from_slice(&(compressed.len() as u32).to_le_bytes());
        zip.extend_from_slice(&(xml.len() as u32).to_le_bytes());
        zip.extend_from_slice(&(name.len() as u16).to_le_bytes());
        zip.extend_from_slice(&0u16.to_le_bytes());
        zip.extend_from_slice(name);
        zip.extend_from_slice(&compressed);

        let cd_offset = zip.len() as u32;
        // Central dir header
        zip.extend_from_slice(&0x0201_4B50u32.to_le_bytes());
        zip.extend_from_slice(&20u16.to_le_bytes());
        zip.extend_from_slice(&20u16.to_le_bytes());
        zip.extend_from_slice(&0u16.to_le_bytes());
        zip.extend_from_slice(&8u16.to_le_bytes());
        zip.extend_from_slice(&0u16.to_le_bytes());
        zip.extend_from_slice(&0u16.to_le_bytes());
        zip.extend_from_slice(&0u32.to_le_bytes());
        zip.extend_from_slice(&(compressed.len() as u32).to_le_bytes());
        zip.extend_from_slice(&(xml.len() as u32).to_le_bytes());
        zip.extend_from_slice(&(name.len() as u16).to_le_bytes());
        zip.extend_from_slice(&0u16.to_le_bytes());
        zip.extend_from_slice(&0u16.to_le_bytes());
        zip.extend_from_slice(&0u16.to_le_bytes());
        zip.extend_from_slice(&0u16.to_le_bytes());
        zip.extend_from_slice(&0u32.to_le_bytes());
        zip.extend_from_slice(&0u32.to_le_bytes());
        zip.extend_from_slice(name);

        let cd_size = zip.len() as u32 - cd_offset;
        // EOCD
        zip.extend_from_slice(&0x0605_4B50u32.to_le_bytes());
        zip.extend_from_slice(&0u16.to_le_bytes());
        zip.extend_from_slice(&0u16.to_le_bytes());
        zip.extend_from_slice(&1u16.to_le_bytes());
        zip.extend_from_slice(&1u16.to_le_bytes());
        zip.extend_from_slice(&cd_size.to_le_bytes());
        zip.extend_from_slice(&cd_offset.to_le_bytes());
        zip.extend_from_slice(&0u16.to_le_bytes());

        let text = extract_docx_text(&zip).unwrap();
        assert_eq!(text, "Deflated TLS Report\nLine 2 & more");
    }

    #[test]
    fn extracts_text_from_rtf() {
        let rtf = document_builder::build_rtf("Hello {Word}\nLine 2");
        let text = extract_rtf_text(&rtf).unwrap();
        assert_eq!(text, "Hello {Word}\nLine 2");
    }

    #[test]
    fn extracts_text_from_pdf() {
        let pdf = document_builder::build_pdf("Hello PDF Report\nSecond line");
        let text = extract_pdf_text(&pdf).unwrap();
        assert!(text.contains("Hello PDF Report"));
        assert!(text.contains("Second line"));
    }
}
