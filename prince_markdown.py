from html import escape
from xml.etree import ElementTree as XML

from latex2mathml.converter import convert
from markdown_it import MarkdownIt
from mdit_py_plugins.dollarmath import dollarmath_plugin
from pygments import highlight
from pygments.formatters import HtmlFormatter
from pygments.lexers import get_lexer_by_name
from pygments.util import ClassNotFound


def highlight_code(source, language, _attributes):
    try:
        lexer = get_lexer_by_name(language)
    except ClassNotFound:
        return escape(source)
    return highlight(source, lexer, HtmlFormatter(nowrap=True))


MATH_NAMESPACE = "http://www.w3.org/1998/Math/MathML"
MATH_ELEMENTS = {
    "math", "mrow", "mi", "mn", "mo", "mtext", "mspace", "ms", "mfrac",
    "msqrt", "mroot", "mstyle", "mpadded", "mphantom", "menclose", "msub",
    "msup", "msubsup", "munder", "mover", "munderover", "mmultiscripts",
    "mprescripts", "none", "mtable", "mtr", "mtd",
}
MATH_ATTRIBUTES = {
    "display", "displaystyle", "scriptlevel", "mathvariant", "stretchy",
    "fence", "separator", "accent", "accentunder", "linethickness",
    "columnalign", "rowalign", "columnspacing", "rowspacing", "notation",
    "width", "height", "depth", "minsize", "maxsize", "lspace", "rspace",
}
XML.register_namespace("", MATH_NAMESPACE)


def math_markup(source, options):
    if len(source) > 1200:
        return escape(source)
    try:
        root = XML.fromstring(convert(source, display="block" if options.get("display_mode") else "inline"))
        for element in root.iter():
            namespace, _, name = element.tag.partition("}")
            if namespace != "{" + MATH_NAMESPACE or name not in MATH_ELEMENTS:
                return escape(source)
            for attribute in list(element.attrib):
                if attribute not in MATH_ATTRIBUTES:
                    del element.attrib[attribute]
        return XML.tostring(root, encoding="unicode", short_empty_elements=False)
    except Exception:
        return escape(source)


parser = MarkdownIt("commonmark", {"html": False, "highlight": highlight_code})
parser.enable(["table", "strikethrough"])
parser.disable("image")
parser.use(dollarmath_plugin, allow_space=False, allow_digits=False, renderer=math_markup)


def render_markdown(content):
    return parser.render(content)
