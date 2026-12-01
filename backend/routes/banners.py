from flask import Blueprint, jsonify
from supabase_client import supabase

banner_bp = Blueprint('banner', __name__)

# =========================
# Endpoint: Obtener todos los banners activos (público)
# =========================
@banner_bp.route('/banners', methods=['GET'])
def obtener_banners():
    try:
        response = supabase.table('banners') \
            .select('*') \
            .eq('activo', True) \
            .order('orden', desc=False) \
            .execute()
        result = jsonify(response.data)
        result.headers['Cache-Control'] = 'public, max-age=30, stale-while-revalidate=120'
        return result, 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500
