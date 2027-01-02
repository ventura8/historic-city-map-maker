"""Stubs for PDFium's own functions as pypdfium2 binds them: the one the repository calls, named as PDFium names it."""

from ctypes import c_void_p

from pypdfium2 import PdfImage

FPDF_PAGEOBJ_IMAGE: int

def FPDFImageObj_GetImageDataDecoded(image: PdfImage, buffer: c_void_p | None, buflen: int, /) -> int: ...
