from bson import ObjectId
from datetime import datetime
from typing import Any, Dict


def doc_to_dict(doc: Dict[str, Any]) -> Dict[str, Any]:
    """Convert a MongoDB document to a JSON-serializable dict.
    - Converts ObjectId to str and datetime to ISO strings
    - Ensures both id and _id are available
    - Removes sensitive fields like password
    """
    if not doc:
        return {}
    out = {}
    for k, v in doc.items():
        if k == "_id":
            out["_id"] = str(v)
            if "id" not in out:
                out["id"] = str(v)
            continue
        if isinstance(v, ObjectId):
            out[k] = str(v)
        elif isinstance(v, datetime):
            out[k] = v.isoformat()
        else:
            out[k] = v
    if "_id" in out and "id" not in out:
        out["id"] = out["_id"]
    out.pop("password", None)
    out.pop("password_hash", None)
    return out
