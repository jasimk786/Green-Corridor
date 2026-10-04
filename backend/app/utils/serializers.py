from bson import ObjectId
from datetime import datetime
from typing import Any, Dict


def doc_to_dict(doc: Dict[str, Any]) -> Dict[str, Any]:
    """Convert a MongoDB document to a JSON-serializable dict.
    - Converts ObjectId to str and datetime to ISO strings
    - Removes sensitive fields like password
    """
    if not doc:
        return {}
    out = {}
    for k, v in doc.items():
        if k == "_id":
            out["_id"] = str(v)
            continue
        if isinstance(v, ObjectId):
            out[k] = str(v)
        elif isinstance(v, datetime):
            out[k] = v.isoformat()
        else:
            out[k] = v
    out.pop("password", None)
    return out
