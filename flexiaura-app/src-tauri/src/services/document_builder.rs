fn crc32(bytes: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &byte in bytes {
        crc ^= u32::from(byte);
        for _ in 0..8 {
            if (crc & 1) != 0 {
                crc = (crc >> 1) ^ 0xEDB8_8320;
            } else {
                crc >>= 1;
            }
        }
    }
    !crc
}

fn push_u16(out: &mut Vec<u8>, value: u16) {
    out.extend_from_slice(&value.to_le_bytes());
}

fn push_u32(out: &mut Vec<u8>, value: u32) {
    out.extend_from_slice(&value.to_le_bytes());
}

fn build_stored_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut central = Vec::new();

    for &(name, data) in entries {
        let name_bytes = name.as_bytes();
        let offset = out.len() as u32;
        let checksum = crc32(data);
        let size = data.len() as u32;

        // Local file header
        push_u32(&mut out, 0x0403_4B50);
        push_u16(&mut out, 20); // version needed to extract
        push_u16(&mut out, 0); // general purpose bit flag
        push_u16(&mut out, 0); // compression method: store
        push_u16(&mut out, 0); // last mod file time
        push_u16(&mut out, 0x0021); // last mod file date (1980-01-01)
        push_u32(&mut out, checksum);
        push_u32(&mut out, size);
        push_u32(&mut out, size);
        push_u16(&mut out, name_bytes.len() as u16);
        push_u16(&mut out, 0); // extra field length
        out.extend_from_slice(name_bytes);
        out.extend_from_slice(data);

        // Central directory file header
        push_u32(&mut central, 0x0201_4B50);
        push_u16(&mut central, 20); // version made by
        push_u16(&mut central, 20); // version needed to extract
        push_u16(&mut central, 0); // flags
        push_u16(&mut central, 0); // compression method: store
        push_u16(&mut central, 0); // last mod file time
        push_u16(&mut central, 0x0021); // last mod file date
        push_u32(&mut central, checksum);
        push_u32(&mut central, size);
        push_u32(&mut central, size);
        push_u16(&mut central, name_bytes.len() as u16);
        push_u16(&mut central, 0); // extra field length
        push_u16(&mut central, 0); // file comment length
        push_u16(&mut central, 0); // disk number start
        push_u16(&mut central, 0); // internal file attributes
        push_u32(&mut central, 0); // external file attributes
        push_u32(&mut central, offset);
        central.extend_from_slice(name_bytes);
    }

    let cd_offset = out.len() as u32;
    let cd_size = central.len() as u32;
    let entry_count = entries.len() as u16;
    out.extend_from_slice(&central);

    // End of central directory record
    push_u32(&mut out, 0x0605_4B50);
    push_u16(&mut out, 0); // number of this disk
    push_u16(&mut out, 0); // disk with start of central directory
    push_u16(&mut out, entry_count);
    push_u16(&mut out, entry_count);
    push_u32(&mut out, cd_size);
    push_u32(&mut out, cd_offset);
    push_u16(&mut out, 0); // comment length

    out
}

fn escape_xml(input: &str) -> String {
    let mut escaped = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => escaped.push_str("&amp;"),
            '<' => escaped.push_str("&lt;"),
            '>' => escaped.push_str("&gt;"),
            '"' => escaped.push_str("&quot;"),
            '\'' => escaped.push_str("&apos;"),
            c if c.is_control() && c != '\t' => {}
            c => escaped.push(c),
        }
    }
    escaped
}

pub fn build_docx(text: &str) -> Vec<u8> {
    let content_types = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>"#;

    let rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"#;

    let mut body = String::new();
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    for line in normalized.split('\n') {
        if line.is_empty() {
            body.push_str("<w:p/>");
        } else {
            body.push_str("<w:p><w:r><w:t xml:space=\"preserve\">");
            body.push_str(&escape_xml(line));
            body.push_str("</w:t></w:r></w:p>");
        }
    }

    let document_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    {body}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>"#
    );

    build_stored_zip(&[
        ("[Content_Types].xml", content_types.as_bytes()),
        ("_rels/.rels", rels.as_bytes()),
        ("word/document.xml", document_xml.as_bytes()),
    ])
}

pub fn build_rtf(text: &str) -> Vec<u8> {
    let mut body = String::with_capacity(text.len() + 32);
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    for (index, line) in normalized.split('\n').enumerate() {
        if index > 0 {
            body.push_str("\\par\n");
        }
        for ch in line.chars() {
            match ch {
                '\\' => body.push_str("\\\\"),
                '{' => body.push_str("\\{"),
                '}' => body.push_str("\\}"),
                '\t' => body.push_str("\\tab "),
                c if c.is_ascii() && !c.is_control() => body.push(c),
                c if c.is_control() => {}
                c => {
                    let code = c as i32;
                    if code <= 0x7FFF {
                        body.push_str(&format!("\\u{code}?"));
                    } else {
                        body.push('?');
                    }
                }
            }
        }
    }

    format!("{{\\rtf1\\ansi\\deff0{{\\fonttbl{{\\f0 Calibri;}}}}\\f0\\fs22\n{body}\n}}").into_bytes()
}

fn escape_pdf_text(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    for ch in line.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '(' => out.push_str("\\("),
            ')' => out.push_str("\\)"),
            c if (' '..='~').contains(&c) => out.push(c),
            '\t' => out.push_str("    "),
            _ => out.push('?'),
        }
    }
    out
}

fn wrap_pdf_lines(text: &str, max_chars: usize) -> Vec<String> {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    let mut lines = Vec::new();
    for raw_line in normalized.split('\n') {
        if raw_line.is_empty() {
            lines.push(String::new());
            continue;
        }
        let mut current = String::new();
        for word in raw_line.split_whitespace() {
            if current.is_empty() {
                current.push_str(word);
            } else if current.chars().count() + 1 + word.chars().count() <= max_chars {
                current.push(' ');
                current.push_str(word);
            } else {
                lines.push(std::mem::take(&mut current));
                current.push_str(word);
            }
        }
        if !current.is_empty() {
            lines.push(current);
        }
    }
    if lines.is_empty() {
        lines.push(String::new());
    }
    lines
}

pub fn build_pdf(text: &str) -> Vec<u8> {
    let lines = wrap_pdf_lines(text, 88);
    let lines_per_page = 46usize;
    let page_chunks: Vec<&[String]> = lines.chunks(lines_per_page).collect();

    // Object layout:
    // 1 = Catalog
    // 2 = Pages
    // 3 = Helvetica font
    // For each page i: page_obj = 4 + i * 2, content_obj = 5 + i * 2
    let mut objects: Vec<String> = Vec::new();
    let page_refs: String = (0..page_chunks.len())
        .map(|i| format!("{} 0 R", 4 + i * 2))
        .collect::<Vec<_>>()
        .join(" ");

    objects.push("<< /Type /Catalog /Pages 2 0 R >>".to_string());
    objects.push(format!(
        "<< /Type /Pages /Kids [{page_refs}] /Count {} >>",
        page_chunks.len()
    ));
    objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_string());

    for (i, chunk) in page_chunks.iter().enumerate() {
        let content_id = 5 + i * 2;
        objects.push(format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {content_id} 0 R >>"
        ));

        let mut stream = String::from("BT\n/F1 12 Tf\n54 740 Td\n15 TL\n");
        for (line_idx, line) in chunk.iter().enumerate() {
            if line_idx > 0 {
                stream.push_str("T*\n");
            }
            stream.push('(');
            stream.push_str(&escape_pdf_text(line));
            stream.push_str(") Tj\n");
        }
        stream.push_str("ET\n");
        objects.push(format!(
            "<< /Length {} >>\nstream\n{stream}endstream",
            stream.len()
        ));
    }

    let mut pdf = String::from("%PDF-1.4\n");
    let mut offsets: Vec<usize> = vec![0];
    for (index, body) in objects.iter().enumerate() {
        offsets.push(pdf.len());
        pdf.push_str(&format!("{} 0 obj\n{body}\nendobj\n", index + 1));
    }

    let xref_offset = pdf.len();
    pdf.push_str(&format!("xref\n0 {}\n", objects.len() + 1));
    pdf.push_str("0000000000 65535 f \n");
    for offset in offsets.iter().skip(1) {
        pdf.push_str(&format!("{offset:010} 00000 n \n"));
    }
    pdf.push_str(&format!(
        "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref_offset}\n%%EOF\n",
        objects.len() + 1
    ));

    pdf.into_bytes()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crc32_matches_known_vector() {
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
    }

    #[test]
    fn build_docx_creates_valid_zip_with_ooxml_entries() {
        let bytes = build_docx("Hello <Word> & friends\nSecond line");
        assert!(bytes.starts_with(b"PK\x03\x04"));
        let as_lossy = String::from_utf8_lossy(&bytes);
        assert!(as_lossy.contains("[Content_Types].xml"));
        assert!(as_lossy.contains("_rels/.rels"));
        assert!(as_lossy.contains("word/document.xml"));
        assert!(as_lossy.contains("Hello &lt;Word&gt; &amp; friends"));
        assert!(as_lossy.contains("Second line"));
    }

    #[test]
    fn build_pdf_creates_valid_header_and_eof() {
        let bytes = build_pdf("Hello PDF (test)");
        let text = String::from_utf8(bytes).unwrap();
        assert!(text.starts_with("%PDF-1.4\n"));
        assert!(text.contains("(Hello PDF \\(test\\)) Tj"));
        assert!(text.ends_with("%%EOF\n"));
    }

    #[test]
    fn build_rtf_escapes_special_characters() {
        let bytes = build_rtf("Hello {World}\nLine 2");
        let text = String::from_utf8(bytes).unwrap();
        assert!(text.starts_with("{\\rtf1"));
        assert!(text.contains("Hello \\{World\\}"));
        assert!(text.contains("\\par\nLine 2"));
    }
}
