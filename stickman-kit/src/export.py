import cairosvg


def svg_to_png(svg_text, path, width=None, height=None):
    """Transparent PNG (cairosvg leaves the background unpainted)."""
    cairosvg.svg2png(bytestring=svg_text.encode(), write_to=str(path),
                     output_width=width, output_height=height)
