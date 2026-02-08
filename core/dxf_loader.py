"""
DXF import: parse 2D profile, validate topology, extrude to 3D, export STEP.

Uses CadQuery's importDXF which handles:
  - All entity types (LINE, ARC, CIRCLE, ELLIPSE, SPLINE, LWPOLYLINE, POLYLINE)
  - Edge chaining into wires (ShapeAnalysis_FreeBounds)
  - Outer/hole classification (sortWiresByBuildOrder)
"""

import logging
import os
import tempfile

import cadquery as cq

log = logging.getLogger("scribe")


def load_dxf_as_step(dxf_path, thickness=None, output_step_path=None):
    """Convert a DXF 2D profile to an extruded 3D STEP file.

    Args:
        dxf_path:        Path to the input DXF file.
        thickness:       Extrusion thickness.  None = auto (1/20 of max dimension).
        output_step_path: Where to write the STEP file.  None = temp file.

    Returns:
        (step_path, thickness_used)

    Raises:
        ValueError: For topology / validation errors surfaced to the user.
    """
    # --- Parse DXF and build faces -------------------------------------------
    try:
        wp = cq.importers.importDXF(dxf_path)
    except Exception as e:
        raise ValueError(f"Failed to read DXF: {e}") from e

    faces = [o for o in wp.objects if isinstance(o, cq.occ_impl.shapes.Face)]

    if len(faces) == 0:
        raise ValueError(
            "DXF contains no closed geometry. "
            "All entities must form at least one closed loop."
        )

    if len(faces) > 1:
        raise ValueError(
            f"DXF contains {len(faces)} separate shapes. "
            "Only one outer profile is allowed (it may contain holes)."
        )

    face = faces[0]

    # --- Auto-calculate thickness if not provided ----------------------------
    bb = face.BoundingBox()
    max_dim = max(bb.xmax - bb.xmin, bb.ymax - bb.ymin)

    if thickness is None:
        thickness = max_dim / 20.0
        log.info("DXF auto-thickness: %.4f  (max dim %.4f)", thickness, max_dim)

    if thickness <= 0:
        raise ValueError("Thickness must be positive")

    # --- Extrude --------------------------------------------------------------
    solid = cq.Workplane("XY").newObject([face]).extrude(thickness)

    # --- Export to STEP -------------------------------------------------------
    if output_step_path is None:
        fd, output_step_path = tempfile.mkstemp(suffix=".step")
        os.close(fd)

    cq.exporters.export(solid, output_step_path)
    log.info("DXF -> STEP exported: %s  (thickness=%.4f)", output_step_path, thickness)

    return output_step_path, thickness
